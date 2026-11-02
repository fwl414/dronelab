import { describe, expect, it } from 'vitest';
import { parseSitlSnapshot, parseSitlStatus, sitlSocketUrl } from './sitl';

describe('parseSitlSnapshot', () => {
  it('把 snake_case 遥测快照转成 camelCase', () => {
    const snapshot = parseSitlSnapshot({
      ts: 1_760_000_000_000,
      mode: 'live',
      source: 'udp://127.0.0.1:14560',
      flight: { armed: true, mode: 'GUIDED', custom_mode: 4, autopilot: 'ArduCopter', system_status: 4 },
      attitude: { roll: 5.7, pitch: -2.1, yaw: 91.2, roll_rate: 0.3, pitch_rate: 0.1, yaw_rate: -0.2 },
      position: { lat: 39.9, lon: 116.4, alt: 120.5, relative_alt: 15, vx: 1.2, vy: 0, vz: -0.4, heading: 90 },
      gps: { fix: 3, fix_label: '3D Fix', satellites: 11, eph: 0.8, epv: null },
      velocity: { airspeed: 3.1, groundspeed: 3.0, heading: 90, throttle: 42, climb: 0.2 },
      battery: { voltage: 12.4, current: 18, remaining: 76 },
      link: { packets: 120, frames: 240, rate: 5, dropped: 3, crc_errors: 1, last_packet_age_ms: 12 },
      events: [{ ts: 1_760_000_000_000, severity: 'INFO', text: 'link stable' }],
    });

    expect(snapshot.mode).toBe('live');
    expect(snapshot.flight).toMatchObject({ armed: true, mode: 'GUIDED', customMode: 4 });
    expect(snapshot.position?.relativeAlt).toBe(15);
    expect(snapshot.gps).toMatchObject({ fixLabel: '3D Fix', satellites: 11, epv: null });
    expect(snapshot.velocity?.groundspeed).toBe(3.0);
    expect(snapshot.battery?.remaining).toBe(76);
    expect(snapshot.link).toMatchObject({ crcErrors: 1, lastPacketAgeMs: 12 });
    expect(snapshot.events[0].text).toBe('link stable');
  });

  it('字段缺失或类型异常时给出安全默认值', () => {
    const snapshot = parseSitlSnapshot({ mode: 'unknown', flight: null });

    expect(snapshot.mode).toBe('idle');
    expect(snapshot.source).toBe('--');
    expect(snapshot.flight).toBeNull();
    expect(snapshot.link).toEqual({
      packets: 0,
      frames: 0,
      rate: 0,
      dropped: 0,
      crcErrors: 0,
      lastPacketAgeMs: null,
    });
    expect(snapshot.events).toEqual([]);
  });
});

describe('parseSitlStatus', () => {
  it('解析桥接状态与回放信息', () => {
    const status = parseSitlStatus({
      enabled: true,
      running: true,
      mode: 'replay',
      bind: '127.0.0.1:14560',
      source: 'replay',
      packets: 0,
      frames: 0,
      rate: 0,
      dropped: 0,
      crc_errors: 0,
      last_packet_age_ms: null,
      error: null,
      replay: { file: 'sitl_sample_flight.jsonl', frames: 275, hz: 5, duration_ms: 55_000 },
      record_file: null,
    });

    expect(status.mode).toBe('replay');
    expect(status.bind).toBe('127.0.0.1:14560');
    expect(status.replay).toMatchObject({ file: 'sitl_sample_flight.jsonl', frames: 275, durationMs: 55_000 });
    expect(status.recordFile).toBeNull();
  });

  it('接口未启动时退回 idle 默认值', () => {
    const status = parseSitlStatus(null);

    expect(status.enabled).toBe(false);
    expect(status.mode).toBe('idle');
    expect(status.replay.file).toBeNull();
    expect(status.error).toBeNull();
  });
});

describe('sitlSocketUrl', () => {
  it('http 协议换成 ws', () => {
    expect(sitlSocketUrl()).toBe('ws://127.0.0.1:8000/api/sitl/ws');
  });
});
