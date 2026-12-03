import { describe, expect, it } from 'vitest';
import { REAL_VEHICLES } from '../data/realVehicle';
import { aggregateFleet, summarizeFlightEnergy } from './fleetHealth';
import type { TwinReplay } from './twinReplay';

/** 悬停 1 秒的最小回放：三帧、油门一致 */
function makeReplay(): TwinReplay {
  return {
    schema: 'aeromind.replay/1',
    source: 'test.jsonl',
    vehicle: 'high',
    durationS: 1,
    maxAltitudeM: 10,
    maxSpeedMs: 1,
    frames: [
      { t: 0, p: [0, 0, -10], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
      { t: 0.5, p: [0.5, 1, -10], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
      { t: 1, p: [1, 2, -10], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
    ],
  };
}

describe('机队能耗与电池健康', () => {
  it('单架次放电量与能量都为正，DoD 按标称容量折算', () => {
    const row = summarizeFlightEnergy(makeReplay());
    const capacityAh = REAL_VEHICLES.high.battery.capacityMah / 1000;

    expect(row.frames).toBe(3);
    expect(row.durationS).toBe(1);
    expect(row.usedAh).toBeGreaterThan(0);
    expect(row.energyWh).toBeGreaterThan(0);
    expect(row.dod).toBeCloseTo(row.usedAh / capacityAh, 6);
    expect(row.cycles).toBeCloseTo(row.usedAh / capacityAh, 6);
    // 平均电流 = 放电量 / 时长，悬停应在 20–40 A
    expect(row.avgCurrentA).toBeGreaterThan(20);
    expect(row.avgCurrentA).toBeLessThan(40);
    expect(row.peakCurrentA).toBeGreaterThanOrEqual(row.avgCurrentA);
    expect(row.minVoltageV).toBeLessThan(REAL_VEHICLES.high.battery.packFullV);
  });

  it('多架次汇总累加能量与时长，并给出平均放电深度', () => {
    const first = summarizeFlightEnergy(makeReplay());
    const second = { ...summarizeFlightEnergy(makeReplay()), name: 'second.jsonl' };
    const fleet = aggregateFleet([first, second]);

    expect(fleet.flights).toBe(2);
    expect(fleet.durationS).toBeCloseTo(2, 6);
    expect(fleet.energyWh).toBeCloseTo(first.energyWh + second.energyWh, 6);
    expect(fleet.usedAh).toBeCloseTo(first.usedAh + second.usedAh, 6);
    expect(fleet.avgDod).toBeCloseTo(first.dod, 6);
    expect(fleet.cycles).toBeCloseTo(first.cycles + second.cycles, 6);
  });

  it('空列表返回全零，避免页面出现 NaN', () => {
    expect(aggregateFleet([])).toEqual({
      flights: 0,
      durationS: 0,
      energyWh: 0,
      usedAh: 0,
      peakCurrentA: 0,
      minVoltageV: 0,
      avgDod: 0,
      cycles: 0,
    });
  });
});
