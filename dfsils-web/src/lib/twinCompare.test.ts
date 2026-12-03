import { describe, expect, it } from 'vitest';
import { compareReplays } from './twinCompare';
import type { TwinReplay } from './twinReplay';

function replay(
  source: string,
  positions: [number, number, number][],
  durationS = positions.length - 1,
): TwinReplay {
  return {
    schema: 'aeromind.replay/1',
    source,
    vehicle: 'high',
    durationS,
    maxAltitudeM: 10,
    maxSpeedMs: 2,
    frames: positions.map((p, index) => ({
      t: index,
      p,
      q: [1, 0, 0, 0] as [number, number, number, number],
      m: [0.5, 0.5, 0.5, 0.5] as [number, number, number, number],
    })),
  };
}

describe('双日志对比', () => {
  it('相同航迹的偏差为 0，起点坐标不同也不受影响', () => {
    const main = replay('main', [
      [0, 0, -10],
      [2, 0, -10],
      [4, 0, -10],
    ]);
    const other = replay('other', [
      [100, -50, -20],
      [102, -50, -20],
      [104, -50, -20],
    ]);

    expect(compareReplays(main, other)).toEqual({
      maxHorizontalM: 0,
      meanHorizontalM: 0,
      maxVerticalM: 0,
      endHorizontalM: 0,
    });
  });

  it('起点对齐后统计相对漂移', () => {
    const main = replay('main', [
      [0, 0, -10],
      [2, 0, -10],
      [4, 0, -10],
    ]);
    // 相对主日志每小时段向东多漂 1 m、向下多沉 1 m
    const other = replay('other', [
      [0, 0, -8],
      [2, 1, -9],
      [4, 2, -10],
    ]);

    const stats = compareReplays(main, other);
    expect(stats).not.toBeNull();
    expect(stats?.maxHorizontalM).toBeCloseTo(2, 6);
    expect(stats?.meanHorizontalM).toBeCloseTo(1, 6);
    expect(stats?.maxVerticalM).toBeCloseTo(2, 6);
    expect(stats?.endHorizontalM).toBeCloseTo(2, 6);
  });

  it('时长不同也能按归一化时间对齐', () => {
    // 主日志 8 s 飞完 4 m，对比日志 4 s 飞完 4 m；归一化进度一致
    const main = replay('main', [
      [0, 0, -10],
      [1, 0, -10],
      [2, 0, -10],
      [3, 0, -10],
      [4, 0, -10],
    ], 8);
    main.frames.forEach((frame, index) => {
      frame.t = index * 2;
    });
    const other = replay('other', [
      [0, 0, -10],
      [1, 0, -10],
      [2, 0, -10],
      [3, 0, -10],
      [4, 0, -10],
    ], 4);

    const stats = compareReplays(main, other);
    expect(stats).not.toBeNull();
    expect(stats?.maxHorizontalM).toBeCloseTo(0, 6);
    expect(stats?.endHorizontalM).toBeCloseTo(0, 6);
  });

  it('空日志返回 null', () => {
    const empty = replay('empty', []);
    expect(compareReplays(empty, replay('other', [[0, 0, -1]]))).toBeNull();
  });
});
