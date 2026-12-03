import { describe, expect, it } from 'vitest';
import { buildCompleteExample, type PlacedPart, type Wire } from '../data/wiringParts';
import { checkWiring, findProblemWires, isCompatible } from './wiringCheck';

const fc: PlacedPart = { instanceId: 'fc', partId: 'fc', x: 0, y: 0 };
const rx: PlacedPart = { instanceId: 'rx', partId: 'rx', x: 300, y: 0 };

const wire = (fromPad: string, toPad: string, toInstance = 'rx'): Wire => ({
  id: `w_${fromPad}_${toPad}`,
  from: { instanceId: 'fc', padId: fromPad },
  to: { instanceId: toInstance, padId: toPad },
});

const link = (
  id: string,
  fromInstance: string,
  fromPad: string,
  toInstance: string,
  toPad: string,
): Wire => ({
  id,
  from: { instanceId: fromInstance, padId: fromPad },
  to: { instanceId: toInstance, padId: toPad },
});

describe('checkWiring', () => {
  it('完整示例通过全部检查', () => {
    const { parts, wires } = buildCompleteExample();
    const report = checkWiring(parts, wires);

    expect(report.passed).toBe(true);
    expect(report.missing).toEqual([]);
    expect(report.wireCount).toBe(43);
    expect(report.checks.every((check) => check.pass)).toBe(true);
  });

  it('检测电平不匹配', () => {
    const report = checkWiring([fc, rx], [wire('3v3', '5v')]);

    const signal = report.checks.find((check) => check.id === 'signal');
    expect(signal?.pass).toBe(false);
    expect(signal?.detail).toMatch(/不匹配/);
    expect(report.passed).toBe(false);
  });

  it('检测电源对地短路', () => {
    const report = checkWiring([fc, rx], [wire('bat', 'gnd')]);

    const short = report.checks.find((check) => check.id === 'short');
    expect(short?.pass).toBe(false);
    expect(short?.detail).toMatch(/短路/);
  });

  it('列出未连接的必需焊盘', () => {
    const report = checkWiring([fc], []);

    const required = report.checks.find((check) => check.id === 'required');
    expect(required?.pass).toBe(false);
    expect(report.missing).toContain('F722 飞控 BAT');
    expect(report.missing).toContain('F722 飞控 M4');
  });

  it('画布为空时直接提示先添加配件', () => {
    const report = checkWiring([], []);
    expect(report.passed).toBe(false);
    expect(report.checks[0].label).toBe('画布内容');
  });

  it('信号焊盘被多根线共用时判失败', () => {
    const gps: PlacedPart = { instanceId: 'gps', partId: 'gps', x: 0, y: 200 };
    const wires = [wire('s1', 'rx'), link('w_shared', 'fc', 's1', 'gps', 'rx')];
    const report = checkWiring([fc, rx, gps], wires);

    const fanout = report.checks.find((check) => check.id === 'fanout');
    expect(fanout?.pass).toBe(false);
    expect(fanout?.detail).toMatch(/共用/);
  });

  it('电机三相跨组会判失败', () => {
    const esc: PlacedPart = { instanceId: 'esc', partId: 'esc', x: 0, y: 0 };
    const motor: PlacedPart = { instanceId: 'motor', partId: 'motor', x: 0, y: 0 };
    const wires = [
      link('w1', 'esc', 'm1a', 'motor', 'a'),
      link('w2', 'esc', 'm1b', 'motor', 'b'),
      link('w3', 'esc', 'm2c', 'motor', 'c'),
    ];
    const motorCheck = checkWiring([esc, motor], wires).checks.find(
      (check) => check.id === 'motor',
    );
    expect(motorCheck?.pass).toBe(false);
    expect(motorCheck?.detail).toMatch(/同一组|相序/);
  });

  it('飞控与电调信号序号交叉会判失败', () => {
    const esc: PlacedPart = { instanceId: 'esc', partId: 'esc', x: 0, y: 0 };
    const wires = [
      link('w1', 'fc', 'm1', 'esc', 'm2'),
      link('w2', 'fc', 'm2', 'esc', 'm1'),
    ];
    const motorCheck = checkWiring([fc, esc], wires).checks.find(
      (check) => check.id === 'motor',
    );
    expect(motorCheck?.pass).toBe(false);
    expect(motorCheck?.detail).toMatch(/序号/);
  });

  it('两根灯条 DIN 对接会判方向接反', () => {
    const led1: PlacedPart = { instanceId: 'led1', partId: 'led', x: 0, y: 0 };
    const led2: PlacedPart = { instanceId: 'led2', partId: 'led', x: 220, y: 0 };
    const reversed = link('w_led', 'led1', 'din', 'led2', 'din');

    const ledCheck = checkWiring([led1, led2], [reversed]).checks.find(
      (check) => check.id === 'led',
    );
    expect(ledCheck?.pass).toBe(false);
    expect(ledCheck?.detail).toMatch(/方向/);
    expect(findProblemWires([led1, led2], [reversed]).has(reversed.id)).toBe(true);
  });

  it('摄像头与图传的视频线方向反接会判失败', () => {
    const camera: PlacedPart = { instanceId: 'camera', partId: 'camera', x: 0, y: 0 };
    const vtx: PlacedPart = { instanceId: 'vtx', partId: 'vtx', x: 300, y: 0 };
    const parts = [fc, camera, vtx];
    const reversed = [
      link('w_cam', 'camera', 'vid', 'fc', 'vtx'),
      link('w_vtx', 'fc', 'cam', 'vtx', 'video'),
    ];

    const video = checkWiring(parts, reversed).checks.find((check) => check.id === 'video');
    expect(video?.pass).toBe(false);
    expect(video?.detail).toMatch(/方向/);
    expect(findProblemWires(parts, reversed).size).toBe(2);
  });

  it('同一设备收发拆到两个串口会判失败', () => {
    const split = [
      link('w_rx_tx', 'fc', 'r1', 'rx', 'tx'),
      link('w_rx_rx', 'fc', 's2', 'rx', 'rx'),
    ];

    const fanout = checkWiring([fc, rx], split).checks.find((check) => check.id === 'fanout');
    expect(fanout?.pass).toBe(false);
    expect(fanout?.detail).toMatch(/两个串口/);
    expect(findProblemWires([fc, rx], split).size).toBe(2);

    const paired = [
      link('w_tx', 'fc', 'r1', 'rx', 'tx'),
      link('w_rx', 'fc', 's1', 'rx', 'rx'),
    ];
    expect(checkWiring([fc, rx], paired).checks.find((check) => check.id === 'fanout')?.pass).toBe(true);
  });

  it('电机三相来自两块不同电调会判失败', () => {
    const escA: PlacedPart = { instanceId: 'escA', partId: 'esc', x: 0, y: 0 };
    const escB: PlacedPart = { instanceId: 'escB', partId: 'esc', x: 200, y: 0 };
    const motor: PlacedPart = { instanceId: 'motor', partId: 'motor', x: 400, y: 0 };
    const mixed = [
      link('w1', 'escA', 'm1a', 'motor', 'a'),
      link('w2', 'escA', 'm1b', 'motor', 'b'),
      link('w3', 'escB', 'm1c', 'motor', 'c'),
    ];

    const motorCheck = checkWiring([escA, escB, motor], mixed).checks.find(
      (check) => check.id === 'motor',
    );
    expect(motorCheck?.pass).toBe(false);
    expect(findProblemWires([escA, escB, motor], mixed).size).toBe(3);
  });

  it('摄像头的视频线未接到图传时判失败', () => {
    const camera: PlacedPart = { instanceId: 'camera', partId: 'camera', x: 0, y: 0 };
    const vtx: PlacedPart = { instanceId: 'vtx', partId: 'vtx', x: 300, y: 0 };

    const video = checkWiring([camera, vtx], []).checks.find((check) => check.id === 'video');
    expect(video?.pass).toBe(false);
  });

  it('两个外设互相连通但没有电源来源时判失败', () => {
    const gps: PlacedPart = { instanceId: 'gps', partId: 'gps', x: 0, y: 200 };
    const wires = [
      link('w_5v', 'rx', '5v', 'gps', 'vcc'),
      link('w_gnd', 'rx', 'gnd', 'gps', 'gnd'),
      link('w_tx', 'rx', 'tx', 'gps', 'rx'),
      link('w_rx', 'rx', 'rx', 'gps', 'tx'),
    ];
    const report = checkWiring([rx, gps], wires);
    const power = report.checks.find((check) => check.id === 'power');

    expect(power?.pass).toBe(false);
    expect(power?.detail).toMatch(/没有接到有效电源/);
    expect(report.passed).toBe(false);
  });

  it('飞控 BAT 未接入电池时 5V 外设仍判无有效电源', () => {
    const battery: PlacedPart = { instanceId: 'bat', partId: 'battery', x: 0, y: 0 };
    const xt60: PlacedPart = { instanceId: 'xt60', partId: 'xt60', x: 200, y: 0 };
    const wires = [
      link('w_pos', 'bat', 'pos', 'xt60', 'pos'),
      link('w_neg', 'bat', 'neg', 'xt60', 'neg'),
      link('w_5v', 'fc', '5v', 'rx', '5v'),
      link('w_gnd', 'fc', 'pgnd', 'rx', 'gnd'),
    ];
    const power = checkWiring([battery, xt60, fc, rx], wires).checks.find(
      (check) => check.id === 'power',
    );

    expect(power?.pass).toBe(false);
    expect(power?.detail).toMatch(/飞控|接收机/);
  });

  it('电源正极已接通但 GND 未回到电池负极时判失败', () => {
    const battery: PlacedPart = { instanceId: 'bat', partId: 'battery', x: 0, y: 0 };
    const xt60: PlacedPart = { instanceId: 'xt60', partId: 'xt60', x: 200, y: 0 };
    const wires = [
      link('w_pos', 'bat', 'pos', 'xt60', 'pos'),
      link('w_neg', 'bat', 'neg', 'xt60', 'neg'),
      link('w_bat', 'xt60', 'pos', 'fc', 'bat'),
      link('w_5v', 'fc', '5v', 'rx', '5v'),
      link('w_gnd', 'rx', 'gnd', 'fc', 'pgnd'),
    ];
    const power = checkWiring([battery, xt60, fc, rx], wires).checks.find(
      (check) => check.id === 'power',
    );

    expect(power?.pass).toBe(false);
    expect(power?.detail).toMatch(/GND 没有回到电池负极/);
  });

  it('摄像头视频未接到图传时判失败，经飞控 CAM/VTX 桥接则通过', () => {
    const camera: PlacedPart = { instanceId: 'camera', partId: 'camera', x: 0, y: 0 };
    const vtx: PlacedPart = { instanceId: 'vtx', partId: 'vtx', x: 300, y: 0 };
    const parts = [fc, camera, vtx];

    const unlinked = checkWiring(parts, []).checks.find((check) => check.id === 'video');
    expect(unlinked?.pass).toBe(false);
    expect(unlinked?.detail).toMatch(/图传/);

    const bridged = checkWiring(parts, [
      link('w_cam', 'camera', 'vid', 'fc', 'cam'),
      link('w_vtx', 'fc', 'vtx', 'vtx', 'video'),
    ]).checks.find((check) => check.id === 'video');
    expect(bridged?.pass).toBe(true);
  });
});

describe('findProblemWires', () => {
  it('标红短路、电平不匹配与被复用的信号线', () => {
    const gps: PlacedPart = { instanceId: 'gps', partId: 'gps', x: 0, y: 200 };
    const first = wire('s1', 'rx');
    const shared = link('w_shared', 'fc', 's1', 'gps', 'rx');
    const mismatch = link('w_mismatch', 'fc', '3v3', 'rx', '5v');
    const short = link('w_short', 'fc', 'bat', 'rx', 'gnd');

    const problems = findProblemWires([fc, rx, gps], [first, shared, mismatch, short]);

    expect(problems.has(first.id)).toBe(true);
    expect(problems.has(shared.id)).toBe(true);
    expect(problems.has(mismatch.id)).toBe(true);
    expect(problems.has(short.id)).toBe(true);
  });

  it('完整示例没有需要标红的导线', () => {
    const { parts, wires } = buildCompleteExample();
    expect(findProblemWires(parts, wires).size).toBe(0);
  });

  it('电源输出并联会被报告标红，且只标出并联路径', () => {
    const { parts, wires } = buildCompleteExample();
    const parallel = link('w_parallel', 'fc', '5v', 'vtx', '5vout');
    const all = [...wires, parallel];
    const source = checkWiring(parts, all).checks.find((check) => check.id === 'source');
    expect(source?.pass).toBe(false);
    expect(source?.detail).toMatch(/并联/);
    expect(findProblemWires(parts, all)).toEqual(new Set([parallel.id]));
  });
});

describe('isCompatible', () => {
  it('允许同 net 与串口交叉，拒绝 TX 对 TX', () => {
    expect(isCompatible('5V', '5V')).toBe(true);
    expect(isCompatible('UART_TX', 'UART_RX')).toBe(true);
    expect(isCompatible('UART_TX', 'UART_TX')).toBe(false);
    expect(isCompatible('5V', 'GND')).toBe(false);
    expect(isCompatible('M1A', 'M1B')).toBe(false);
  });
});
