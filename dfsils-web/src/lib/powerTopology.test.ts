import { describe, expect, it } from 'vitest';
import { buildCompleteExample, type PlacedPart, type Wire } from '../data/wiringParts';
import { buildPowerTopology } from './powerTopology';

const link = (id: string, from: string, fromPad: string, to: string, toPad: string): Wire => ({
  id,
  from: { instanceId: from, padId: fromPad },
  to: { instanceId: to, padId: toPad },
});

const battery: PlacedPart = { instanceId: 'bat', partId: 'battery', x: 0, y: 0 };
const xt60: PlacedPart = { instanceId: 'xt60', partId: 'xt60', x: 200, y: 0 };
const fc: PlacedPart = { instanceId: 'fc', partId: 'fc', x: 400, y: 0 };
const rx: PlacedPart = { instanceId: 'rx', partId: 'rx', x: 700, y: 0 };

describe('buildPowerTopology', () => {
  it('完整示例中飞控与图传 5V 网络及地回路同时成立', () => {
    const { parts, wires } = buildCompleteExample();
    const topology = buildPowerTopology(parts, wires);

    expect(topology.batteryConnected).toBe(true);
    expect(topology.activeFc).toHaveLength(1);
    expect(topology.activeVtx).toHaveLength(1);
    expect(topology.fcFiveKeys.has('rx:5v')).toBe(true);
    expect(topology.fcFiveKeys.has('camera:5v')).toBe(false);
    expect(topology.vtxFiveKeys.has('camera:5v')).toBe(true);
    // 飞控 GND 与 PGND 内部共地，外设地通过 PGND 回到电池负极
    expect(topology.gndKeys.has('fc:pgnd')).toBe(true);
    expect(topology.gndKeys.has('camera:gnd')).toBe(true);
  });

  it('电池只接一极或飞控 BAT 未上电时不产生有效电源网络', () => {
    const oneLead = buildPowerTopology(
      [battery, xt60],
      [link('w1', 'bat', 'neg', 'xt60', 'neg')],
    );
    expect(oneLead.batteryConnected).toBe(false);
    expect(oneLead.vbatKeys.size).toBe(0);

    const noBatFeed = buildPowerTopology(
      [battery, xt60, fc, rx],
      [
        link('w1', 'bat', 'pos', 'xt60', 'pos'),
        link('w2', 'bat', 'neg', 'xt60', 'neg'),
        link('w3', 'fc', '5v', 'rx', '5v'),
        link('w4', 'fc', 'pgnd', 'rx', 'gnd'),
      ],
    );
    expect(noBatFeed.activeFc).toHaveLength(0);
    expect(noBatFeed.fcFiveKeys.size).toBe(0);
  });

  it('地回路悬空时 GND 焊盘不会进入电池负极网络', () => {
    const topology = buildPowerTopology(
      [battery, xt60, fc],
      [
        link('w1', 'bat', 'pos', 'xt60', 'pos'),
        link('w2', 'bat', 'neg', 'xt60', 'neg'),
        link('w3', 'xt60', 'pos', 'fc', 'bat'),
        link('w4', 'fc', 'pgnd', 'fc', 'gnd'),
      ],
    );

    expect(topology.vbatKeys.has('fc:bat')).toBe(true);
    expect(topology.gndKeys.has('fc:gnd')).toBe(false);
    expect(topology.gndKeys.has('fc:pgnd')).toBe(false);
  });
});
