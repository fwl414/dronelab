import { describe, expect, it } from 'vitest';
import { buildFlightEvents } from './flightEvents';
import { analyzeTwinFlight, type TwinFrame, type TwinReplay } from './twinReplay';

function frame(t: number, north: number, altitude: number): TwinFrame {
  return {
    t,
    p: [north, 0, -altitude],
    q: [1, 0, 0, 0],
    m: [0.5, 0.5, 0.5, 0.5],
  };
}

function replay(frames: TwinFrame[]): TwinReplay {
  return {
    schema: 'aeromind.replay/1',
    source: 'test.jsonl',
    vehicle: 'high',
    durationS: frames[frames.length - 1].t,
    maxAltitudeM: 0,
    maxSpeedMs: 0,
    frames,
  };
}

describe('飞行事件流', () => {
  it('按时间排出去、峰值与落地', () => {
    const data = replay([
      frame(0, 0, 0),
      frame(1, 1, 0.6),
      frame(2, 2, 5),
      frame(3, 3, 4),
      frame(4, 4, 0.2),
    ]);
    const events = buildFlightEvents(data, analyzeTwinFlight(data));
    const kinds = events.map((event) => event.kind);

    expect(kinds).toContain('takeoff');
    expect(kinds).toContain('peak-altitude');
    expect(kinds).toContain('peak-speed');
    expect(kinds).toContain('landing');
    expect(events.map((event) => event.t)).toEqual(
      [...events.map((event) => event.t)].sort((a, b) => a - b),
    );
    expect(events.find((event) => event.kind === 'takeoff')?.title).toBe('起飞离地');
  });

  it('起点已在空中时标成起点事件，不伪造起飞', () => {
    const data = replay([frame(0, 0, 10), frame(1, 1, 11), frame(2, 2, 10.5)]);
    const events = buildFlightEvents(data, analyzeTwinFlight(data));
    expect(events.find((event) => event.kind === 'takeoff')?.title).toBe('起点已在空中');
    expect(events.some((event) => event.kind === 'landing')).toBe(false);
  });

  it('复盘告警会原样并入事件流', () => {
    const data = replay([
      frame(0, 0, 5),
      frame(1, 0, 5),
      frame(2, 0, 5),
    ]);
    // 四路满油门触发一次电机饱和告警
    const saturated = data.frames.map((item) => ({ ...item, m: [1, 1, 1, 1] as TwinFrame['m'] }));
    const events = buildFlightEvents(
      { ...data, frames: saturated },
      analyzeTwinFlight({ ...data, frames: saturated }),
    );
    expect(events.some((event) => event.kind === 'saturation')).toBe(true);
  });
});
