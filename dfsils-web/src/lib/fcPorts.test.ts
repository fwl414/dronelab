import { describe, expect, it } from 'vitest';
import { buildCompleteExample, type PlacedPart, type Wire } from '../data/wiringParts';
import { buildFcPortTable } from './fcPorts';

const fc: PlacedPart = { instanceId: 'fc-1', partId: 'fc', x: 0, y: 0 };
const rx: PlacedPart = { instanceId: 'rx-1', partId: 'rx', x: 400, y: 0 };
const gps: PlacedPart = { instanceId: 'gps-1', partId: 'gps', x: 600, y: 0 };

const link = (id: string, from: string, fromPad: string, to: string, toPad: string): Wire => ({
  id,
  from: { instanceId: from, padId: fromPad },
  to: { instanceId: to, padId: toPad },
});

const row = (rows: ReturnType<typeof buildFcPortTable>, id: string) =>
  rows.find((item) => item.port.id === id)!;

describe('buildFcPortTable', () => {
  it('巡检示例中 UART1 接接收机、UART2 接 GPS', () => {
    const { parts, wires } = buildCompleteExample();
    const rows = buildFcPortTable(parts, wires);

    const uart1 = row(rows, 'uart1');
    expect(uart1.status).toBe('used');
    expect(uart1.devices[0]).toMatch(/ELRS 接收机/);
    expect(uart1.wireCount).toBe(2);

    const uart2 = row(rows, 'uart2');
    expect(uart2.status).toBe('used');
    expect(uart2.devices[0]).toMatch(/GPS/);

    // 模拟图中摄像头直连图传，飞控视频焊盘保持空闲
    expect(row(rows, 'cam').status).toBe('free');
    expect(row(rows, 'vtx').status).toBe('free');
    expect(row(rows, 'led').status).toBe('used');
    expect(row(rows, 'buzzer').status).toBe('used');
  });

  it('同一 UART 接两个设备时判为冲突', () => {
    const wires = [
      link('w1', 'fc-1', 's1', 'rx-1', 'rx'),
      link('w2', 'fc-1', 'r1', 'gps-1', 'tx'),
    ];
    const uart1 = row(buildFcPortTable([fc, rx, gps], wires), 'uart1');

    expect(uart1.status).toBe('conflict');
    expect(uart1.detail).toMatch(/多设备占用/);
  });

  it('同一设备拆到两个 UART 时两个端口都标记冲突', () => {
    const wires = [
      link('w1', 'fc-1', 's1', 'rx-1', 'rx'),
      link('w2', 'fc-1', 'r2', 'rx-1', 'tx'),
    ];
    const rows = buildFcPortTable([fc, rx], wires);

    expect(row(rows, 'uart1').status).toBe('conflict');
    expect(row(rows, 'uart2').status).toBe('conflict');
    expect(row(rows, 'uart1').detail).toMatch(/UART1 \/ UART2/);
    expect(row(rows, 'uart1').detail).toMatch(/同一串口/);
  });

  it('未放置飞控时端口表全部显示为空闲占位', () => {
    const rows = buildFcPortTable([], []);
    expect(rows).toHaveLength(7);
    expect(rows.every((item) => item.status === 'free')).toBe(true);
    expect(rows[0].detail).toBe('未放置飞控');
  });
});
