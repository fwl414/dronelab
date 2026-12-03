import { describe, expect, it } from 'vitest';
import { buildCompleteExample, type PlacedPart, type Wire } from '../data/wiringParts';
import { computePowerBudget } from './powerBudget';

const link = (id: string, from: string, fromPad: string, to: string, toPad: string): Wire => ({
  id,
  from: { instanceId: from, padId: fromPad },
  to: { instanceId: to, padId: toPad },
});

const battery: PlacedPart = { instanceId: 'bat-1', partId: 'battery', x: 0, y: 0 };
const xt60: PlacedPart = { instanceId: 'xt60-1', partId: 'xt60', x: 200, y: 0 };
const esc: PlacedPart = { instanceId: 'esc-1', partId: 'esc', x: 400, y: 0 };
const fc: PlacedPart = { instanceId: 'fc-1', partId: 'fc', x: 700, y: 0 };
const rx: PlacedPart = { instanceId: 'rx-1', partId: 'rx', x: 950, y: 0 };

describe('computePowerBudget', () => {
  it('巡检示例按已接通电源的配件统计 5V 与 VBAT 负载', () => {
    const { parts, wires } = buildCompleteExample();
    const budget = computePowerBudget(parts, wires);

    // fc / rx / gps / led / camera / buzzer 走 5V；esc / vtx 走 VBAT
    expect(budget.loads).toHaveLength(8);
    expect(budget.fiveVoltA).toBeCloseTo(0.64, 2);
    expect(budget.vbatA).toBeCloseTo(0.47, 2);
    // 5V 负载经 85% 效率 BEC 折算到 22.2V 电池端
    expect(budget.batteryA).toBeCloseTo(0.64, 2);
    expect(budget.flightMinutes).toBe(98);
    expect(budget.warnings).toEqual([]);
  });

  it('未接电源的配件不计入负载', () => {
    const parts = [battery, xt60, esc, fc, rx];
    const wires = [
      link('w1', 'bat-1', 'pos', 'xt60-1', 'pos'),
      link('w2', 'bat-1', 'neg', 'xt60-1', 'neg'),
      link('w3', 'xt60-1', 'pos', 'esc-1', 'bat+'),
      link('w4', 'xt60-1', 'neg', 'esc-1', 'bat-'),
    ];
    const budget = computePowerBudget(parts, wires);

    // 飞控 BAT 未接线，接收机也没有 5V 连接
    expect(budget.loads.map((load) => load.partId)).toEqual(['esc']);
    expect(budget.fiveVoltA).toBe(0);
    expect(budget.batteryA).toBeCloseTo(0.12, 2);
  });

  it('没有电池时给出提示而不是虚报续航', () => {
    const budget = computePowerBudget([rx], []);
    expect(budget.batteryPresent).toBe(false);
    expect(budget.loads).toHaveLength(0);
    expect(budget.flightMinutes).toBe(0);
    expect(budget.warnings[0]).toMatch(/未放置电池/);
  });

  it('电池未接线时提示先连接正负极', () => {
    const budget = computePowerBudget([battery], []);
    expect(budget.batteryPresent).toBe(true);
    expect(budget.batteryConnected).toBe(false);
    expect(budget.warnings[0]).toMatch(/未接入电路/);
  });

  it('电池只接一极时不算接通', () => {
    const budget = computePowerBudget(
      [battery, xt60],
      [link('w1', 'bat-1', 'neg', 'xt60-1', 'neg')],
    );
    expect(budget.batteryConnected).toBe(false);
    expect(budget.flightMinutes).toBe(0);
    expect(budget.warnings[0]).toMatch(/未接入电路/);
  });

  it('飞控 BAT 未接电池时，不统计其 5V 网络与续航', () => {
    const wires = [
      link('w1', 'bat-1', 'pos', 'xt60-1', 'pos'),
      link('w2', 'bat-1', 'neg', 'xt60-1', 'neg'),
      link('w3', 'fc-1', '5v', 'rx-1', '5v'),
      link('w4', 'fc-1', 'pgnd', 'rx-1', 'gnd'),
    ];
    const budget = computePowerBudget([battery, xt60, fc, rx], wires);

    expect(budget.loads).toEqual([]);
    expect(budget.fiveVoltA).toBe(0);
    expect(budget.batteryA).toBe(0);
    expect(budget.flightMinutes).toBe(0);
    expect(budget.warnings[0]).toMatch(/没有检测到已供电的负载/);
  });

  it('GND 未回到电池负极的负载不计入功耗与续航', () => {
    const wires = [
      link('w1', 'bat-1', 'pos', 'xt60-1', 'pos'),
      link('w2', 'bat-1', 'neg', 'xt60-1', 'neg'),
      link('w3', 'xt60-1', 'pos', 'fc-1', 'bat'),
      link('w4', 'fc-1', '5v', 'rx-1', '5v'),
      link('w5', 'rx-1', 'gnd', 'fc-1', 'pgnd'),
    ];
    const budget = computePowerBudget([battery, xt60, fc, rx], wires);

    expect(budget.loads).toEqual([]);
    expect(budget.flightMinutes).toBe(0);
    expect(budget.warnings[0]).toMatch(/没有检测到已供电的负载/);
  });

  it('图传 5V OUT 供出的摄像头不计入飞控 BEC 余量', () => {
    const { parts, wires } = buildCompleteExample();
    const budget = computePowerBudget(parts, wires);
    const camera = budget.loads.find((load) => load.partId === 'camera');
    const rx = budget.loads.find((load) => load.partId === 'rx');

    expect(camera?.source).toBe('vtx');
    expect(rx?.source).toBe('fc');
    expect(budget.fiveVoltA).toBeCloseTo(0.64, 2);
    // fc 0.12 + rx 0.06 + gps 0.05 + led 0.18 + buzzer 0.03 = 0.44A
    expect(budget.becUsage).toBeCloseTo(0.44 / 3, 3);
  });
});
