import { describe, expect, it } from 'vitest';
import { diffFlightParams } from './flightDiff';
import type { TwinFlightSummary } from './twinReplay';

function summary(patch: Partial<TwinFlightSummary> = {}): TwinFlightSummary {
  return {
    frames: 100,
    durationS: 10,
    maxAltitudeM: 12,
    maxSpeedMs: 3,
    avgThrottle: 0.5,
    hoverRatio: 0.2,
    saturationS: 0,
    maxTiltDeg: 10,
    attitudeBreachS: 0,
    usedAh: 1,
    peakCurrentA: 30,
    minVoltageV: 23,
    alerts: [],
    ...patch,
  };
}

describe('飞行参数 diff', () => {
  it('逐项给出两段日志的值与差值', () => {
    const rows = diffFlightParams(
      summary(),
      summary({ durationS: 12.5, maxAltitudeM: 15, avgThrottle: 0.62, minVoltageV: 22.4 }),
    );

    expect(rows.find((row) => row.key === 'duration')).toMatchObject({
      a: 10,
      b: 12.5,
      delta: 2.5,
      unit: 's',
    });
    expect(rows.find((row) => row.key === 'altitude')?.delta).toBe(3);
    // 油门在展示层换算成百分比
    expect(rows.find((row) => row.key === 'throttle')).toMatchObject({
      a: 50,
      b: 62,
      delta: 12,
      unit: '%',
    });
    expect(rows.find((row) => row.key === 'voltage')?.delta).toBeCloseTo(-0.6, 6);
  });

  it('覆盖全部九项飞行参数', () => {
    const rows = diffFlightParams(summary(), summary());
    expect(rows).toHaveLength(9);
    expect(rows.every((row) => row.delta === 0)).toBe(true);
  });
});
