import { describe, expect, it } from 'vitest';
import {
  channelSamples,
  normalizeSamples,
  ratioOfTime,
  summarizeWindow,
  timeAtRatio,
} from './flightChannels';
import type { TwinFrame, TwinReplay } from './twinReplay';

function frame(t: number, p: [number, number, number], m = 0.5): TwinFrame {
  return { t, p, q: [1, 0, 0, 0], m: [m, m, m, m] };
}

function replay(frames: TwinFrame[], durationS = 4): TwinReplay {
  return {
    schema: 'aeromind.replay/1',
    source: 'test.jsonl',
    vehicle: 'high',
    durationS,
    maxAltitudeM: 10,
    maxSpeedMs: 2,
    frames,
  };
}

describe('航迹通道采样', () => {
  it('高度取 NED 的负向下坐标，油门取四路均值', () => {
    const frames = [frame(0, [0, 0, -3], 0.4), frame(1, [0, 0, -7], 0.8)];
    expect(channelSamples(frames, 'altitude')).toEqual([3, 7]);
    expect(channelSamples(frames, 'throttle')).toEqual([0.4, 0.8]);
  });

  it('速度按前后帧差分，端点复用相邻帧', () => {
    const frames = [
      frame(0, [0, 0, -5]),
      frame(1, [3, 0, -5]),
      frame(2, [6, 0, -5]),
    ];
    expect(channelSamples(frames, 'speed')).toEqual([3, 3, 3]);
  });

  it('归一化后落在 0..1，恒定通道取中间值', () => {
    expect(normalizeSamples([2, 4, 6])).toEqual([0, 0.5, 1]);
    expect(normalizeSamples([5, 5])).toEqual([0.5, 0.5]);
    expect(normalizeSamples([])).toEqual([]);
  });
});

describe('曲线时间换算', () => {
  const points = [{ t: 0 }, { t: 2 }, { t: 4 }];

  it('横向比例换算成采样时刻，越界时夹到两端', () => {
    expect(timeAtRatio(points, 0)).toBe(0);
    expect(timeAtRatio(points, 0.5)).toBe(2);
    expect(timeAtRatio(points, 1)).toBe(4);
    expect(timeAtRatio(points, 2)).toBe(4);
    expect(timeAtRatio(points, -1)).toBe(0);
  });

  it('时刻反查回曲线比例，取最近采样点', () => {
    expect(ratioOfTime(points, 0)).toBe(0);
    expect(ratioOfTime(points, 1.8)).toBe(0.5);
    expect(ratioOfTime(points, 3.9)).toBe(1);
    expect(ratioOfTime([], 1)).toBe(0);
  });
});

describe('刷选窗口统计', () => {
  const data = replay([
    frame(0, [0, 0, -2], 0.4),
    frame(1, [2, 0, -4], 0.5),
    frame(2, [4, 0, -6], 0.6),
    frame(3, [6, 0, -8], 0.7),
  ]);

  it('统计窗口内峰值速度、峰值高度与平均油门', () => {
    const stats = summarizeWindow(data, 1, 2);
    expect(stats).not.toBeNull();
    expect(stats?.frames).toBe(2);
    expect(stats?.durationS).toBe(1);
    expect(stats?.maxSpeedMs).toBeCloseTo(2, 6);
    expect(stats?.maxAltitudeM).toBe(6);
    expect(stats?.meanThrottle).toBeCloseTo(0.55, 6);
  });

  it('窗口倒置自动交换，空窗口返回 null', () => {
    expect(summarizeWindow(data, 2, 1)?.frames).toBe(2);
    expect(summarizeWindow(data, 9, 10)).toBeNull();
  });
});
