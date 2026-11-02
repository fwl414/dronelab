import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchSitlStatus, openSitlStream, type SitlStreamHandlers } from '../api/sitl';
import Sitl from './Sitl';

vi.mock('../api/sitl', () => ({
  fetchSitlStatus: vi.fn(),
  openSitlStream: vi.fn(),
}));

const status = () => ({
  enabled: true,
  running: true,
  mode: 'replay' as const,
  bind: '127.0.0.1:14560',
  source: null,
  packets: 0,
  frames: 0,
  rate: 0,
  dropped: 0,
  crcErrors: 0,
  lastPacketAgeMs: null,
  error: null,
  replay: {
    file: 'sitl_sample_flight.jsonl',
    frames: 275,
    hz: 5,
    durationMs: 55_000,
  },
  recordFile: null,
});

const snapshot = () => ({
  ts: 1_760_000_000_000,
  mode: 'live' as const,
  source: 'udp://127.0.0.1:14560',
  flight: { armed: true, mode: 'GUIDED', customMode: 4, autopilot: 'ArduCopter', systemStatus: 4 },
  attitude: { roll: 5.7, pitch: -2.1, yaw: 91.2, rollRate: 0, pitchRate: 0, yawRate: 0 },
  position: { lat: 39.9, lon: 116.4, alt: 120.5, relativeAlt: 15, vx: 1.2, vy: 0, vz: -0.4, heading: 90 },
  gps: { fix: 3, fixLabel: '3D Fix', satellites: 11, eph: 0.8, epv: null },
  velocity: { airspeed: 3.1, groundspeed: 3.0, heading: 90, throttle: 42, climb: 0.2 },
  battery: { voltage: 12.4, current: 18, remaining: 76 },
  link: { packets: 120, frames: 240, rate: 5, dropped: 3, crcErrors: 1, lastPacketAgeMs: 12 },
  events: [{ ts: 1_760_000_000_000, severity: 'INFO', text: 'link stable' }],
});

let handlers: SitlStreamHandlers | null = null;
const closeStream = vi.fn();

beforeEach(() => {
  handlers = null;
  closeStream.mockReset();
  vi.mocked(fetchSitlStatus).mockReset().mockResolvedValue(status());
  vi.mocked(openSitlStream)
    .mockReset()
    .mockImplementation((next) => {
      handlers = next;
      next.onState?.('open');
      return closeStream;
    });
});

describe('SITL 遥测台', () => {
  it('加载桥接状态并展示回放提示', async () => {
    render(<Sitl />);

    await waitFor(() => expect(fetchSitlStatus).toHaveBeenCalledTimes(1));

    expect(await screen.findByText('录制回放')).toBeInTheDocument();
    expect(screen.getByText(/正在循环播放「sitl_sample_flight\.jsonl」/)).toBeInTheDocument();
    // 监听地址同时出现在链路统计和接入说明里
    expect(screen.getAllByText('127.0.0.1:14560')).toHaveLength(2);
    expect(screen.getByText(/sitl_sample_flight\.jsonl · 275 帧/)).toBeInTheDocument();
  });

  it('收到实时快照后刷新仪表与链路数据', async () => {
    render(<Sitl />);
    await screen.findByText('录制回放');

    await waitFor(() => expect(handlers).not.toBeNull());
    handlers!.onSnapshot(snapshot());

    await waitFor(() => expect(screen.getByText('实时 MAVLink')).toBeInTheDocument());
    expect(screen.getByText('ARMED')).toBeInTheDocument();
    expect(screen.getByText('GUIDED')).toBeInTheDocument();
    expect(screen.getByText('15.0')).toBeInTheDocument();
    expect(screen.getByText('3D Fix')).toBeInTheDocument();
    expect(screen.getByText('12.40 V')).toBeInTheDocument();
    expect(screen.getByText('link stable')).toBeInTheDocument();
    // 实时模式下不再显示回放提示
    expect(screen.queryByText(/正在循环播放/)).not.toBeInTheDocument();
  });

  it('状态接口失败时提示后端未启动', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(fetchSitlStatus).mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    render(<Sitl />);

    expect(
      await screen.findByText('SITL 桥接状态加载失败，请确认后端已启动。'),
    ).toBeInTheDocument();
  });

  it('重连按钮会重建订阅并释放旧连接', async () => {
    vi.mocked(fetchSitlStatus).mockResolvedValue(status());
    render(<Sitl />);
    await screen.findByText('录制回放');

    screen.getByRole('button', { name: /重连/ }).click();

    await waitFor(() => expect(fetchSitlStatus).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(closeStream).toHaveBeenCalledTimes(1));
  });
});
