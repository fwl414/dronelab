import { describe, expect, it } from 'vitest';
import { REAL_VEHICLES } from '../data/realVehicle';
import {
  altitudeOf,
  analyzeTwinFlight,
  attitudeDeg,
  estimateTwinPower,
  frameIndexAt,
  quaternionForScene,
  speedAt,
  type TwinReplay,
} from './twinReplay';

/** 造两帧最小回放：悬停 10 m，机头朝北，油门一致 */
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

describe('真机回放', () => {
  it('按时间取帧并夹在区间内', () => {
    const replay = makeReplay();
    expect(frameIndexAt(replay, -5)).toBe(0);
    expect(frameIndexAt(replay, 0.1)).toBe(0);
    expect(frameIndexAt(replay, 0.6)).toBe(1);
    expect(frameIndexAt(replay, 99)).toBe(2);
  });

  it('高度与速度按 NED 换算，向下为正的位置取反', () => {
    const replay = makeReplay();
    expect(altitudeOf(replay.frames[0])).toBe(10);
    const speed = speedAt(replay, 1);
    expect(speed.horizontal).toBeCloseTo(Math.hypot(1, 2), 5);
    expect(speed.vertical).toBeCloseTo(0, 5);
  });

  it('单位四元数在场景里也是单位姿态', () => {
    const [x, y, z, w] = quaternionForScene([1, 0, 0, 0]);
    expect(x).toBeCloseTo(0, 5);
    expect(y).toBeCloseTo(0, 5);
    expect(z).toBeCloseTo(0, 5);
    expect(w).toBeCloseTo(1, 5);
  });

  it('NED 偏航 90°（机头朝东）对应场景里绕 Y 轴 -90°', () => {
    // yaw = +90°，q = [w, x, y, z] = [cos45, 0, 0, sin45]
    const half = Math.SQRT1_2;
    const [x, y, z, w] = quaternionForScene([half, 0, 0, half]);
    expect(x).toBeCloseTo(0, 5);
    expect(z).toBeCloseTo(0, 5);
    expect(y).toBeCloseTo(-half, 5);
    expect(w).toBeCloseTo(half, 5);
    expect(attitudeDeg([half, 0, 0, half]).yaw).toBeCloseTo(90, 4);
  });

  it('按四路油门反推功率与电流，悬停油门接近实测悬停功率', () => {
    const replay = makeReplay();
    const estimate = estimateTwinPower(replay);
    const hover = REAL_VEHICLES.high.hover;

    expect(estimate.points).toHaveLength(3);
    // 0.5 的油门略低于实测悬停命令 0.5132，功率应略低于悬停功率
    expect(estimate.points[1].powerW).toBeCloseTo(
      hover.powerW * (0.5 / hover.motorCommand) ** 1.5,
      1,
    );
    expect(estimate.points[1].powerW).toBeGreaterThan(hover.powerW * 0.9);
    expect(estimate.points[1].powerW).toBeLessThan(hover.powerW);
    // I = P / V，满电 6S 下悬停电流在 25 A 上下
    expect(estimate.points[1].currentA).toBeGreaterThan(20);
    expect(estimate.points[1].currentA).toBeLessThan(40);
    // 内阻压降让端电压低于满电，且随放电缓慢下降
    expect(estimate.startV).toBeLessThan(REAL_VEHICLES.high.battery.packFullV);
    expect(estimate.endV).toBeLessThanOrEqual(estimate.startV);
    expect(estimate.usedAh).toBeGreaterThan(0);
  });

  it('大油门帧会抬高瞬时电流峰值', () => {
    const replay = makeReplay();
    replay.frames[2].m = [1, 1, 1, 1];
    const estimate = estimateTwinPower(replay);

    expect(estimate.peakCurrentA).toBe(estimate.points[2].currentA);
    expect(estimate.points[2].currentA).toBeGreaterThan(estimate.points[0].currentA * 2);
  });

  it('平稳悬停的复盘没有告警，统计量与日志一致', () => {
    const summary = analyzeTwinFlight(makeReplay());

    expect(summary.frames).toBe(3);
    expect(summary.durationS).toBe(1);
    expect(summary.maxAltitudeM).toBe(10);
    expect(summary.maxSpeedMs).toBeCloseTo(Math.hypot(1, 2), 5);
    expect(summary.avgThrottle).toBeCloseTo(0.5, 5);
    // 0.5 落在高性能款悬停油门 ±3% 内
    expect(summary.hoverRatio).toBe(1);
    expect(summary.saturationS).toBe(0);
    expect(summary.maxTiltDeg).toBeCloseTo(0, 4);
    expect(summary.alerts).toEqual([]);
    expect(summary.usedAh).toBeGreaterThan(0);
  });

  it('饱和、超限与快速下降各记一次，连续越界不重复告警', () => {
    const pitch40: [number, number, number, number] = [
      Math.cos(Math.PI / 9),
      0,
      Math.sin(Math.PI / 9),
      0,
    ];
    const replay: TwinReplay = {
      ...makeReplay(),
      durationS: 2,
      frames: [
        { t: 0, p: [0, 0, -10], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
        { t: 0.5, p: [0, 0, -10], q: [1, 0, 0, 0], m: [1, 0.5, 0.5, 0.5] },
        { t: 1, p: [0, 0, -10], q: pitch40, m: [1, 0.5, 0.5, 0.5] },
        { t: 1.5, p: [0, 0, -8], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
        { t: 2, p: [0, 0, -8], q: pitch40, m: [0.5, 0.5, 0.5, 0.5] },
      ],
    };

    const summary = analyzeTwinFlight(replay);
    const saturation = summary.alerts.filter((alert) => alert.code === 'saturation');
    const attitude = summary.alerts.filter((alert) => alert.code === 'attitude');
    const descent = summary.alerts.filter((alert) => alert.code === 'descent');

    // 连续两帧满油门只记一次
    expect(saturation).toHaveLength(1);
    expect(saturation[0]).toMatchObject({ t: 0.5, level: 'danger' });
    // 姿态回落后再次超限会重新告警
    expect(attitude.map((alert) => alert.t)).toEqual([1, 2]);
    expect(attitude[0].level).toBe('danger');
    expect(descent).toHaveLength(1);
    expect(descent[0]).toMatchObject({ t: 1.5, level: 'danger' });
    expect(summary.saturationS).toBeCloseTo(1, 5);
    expect(summary.attitudeBreachS).toBeCloseTo(1, 5);
    expect(summary.maxTiltDeg).toBeCloseTo(40, 4);
    // 告警时间轴按时间排序
    expect(summary.alerts.map((alert) => alert.t)).toEqual([0.5, 1, 1.5, 2]);
  });
});
