/**
 * 双日志对比：两条航迹都以各自起飞点为原点，按归一化时间对齐后逐点比较。
 *
 * 这样即使两段飞行时长不同、起飞坐标不同，也能回答「同一任务下
 * 这次飞得比上次偏了多少、高度差多少」。
 */

import { frameIndexAt, type TwinReplay } from './twinReplay';

export interface TwinCompareStats {
  /** 水平方向最大偏差（米） */
  maxHorizontalM: number;
  /** 水平方向平均偏差（米） */
  meanHorizontalM: number;
  /** 高度方向最大偏差（米） */
  maxVerticalM: number;
  /** 航迹末端的水平偏差（米） */
  endHorizontalM: number;
}

/**
 * 按归一化时间各采样 count 个点，比较相对起飞点的位移。
 * 任一日志没有帧时返回 null。
 */
export function compareReplays(
  main: TwinReplay,
  other: TwinReplay,
  count = 120,
): TwinCompareStats | null {
  if (main.frames.length === 0 || other.frames.length === 0) return null;

  const mainStart = main.frames[0].p;
  const otherStart = other.frames[0].p;
  const mainDuration = Math.max(0.001, main.durationS);
  const otherDuration = Math.max(0.001, other.durationS);
  const samples = Math.max(2, Math.min(count, main.frames.length, other.frames.length));

  let maxHorizontal = 0;
  let sumHorizontal = 0;
  let maxVertical = 0;
  let endHorizontal = 0;

  for (let index = 0; index < samples; index += 1) {
    const progress = index / (samples - 1);
    const mainFrame = main.frames[frameIndexAt(main, progress * mainDuration)];
    const otherFrame = other.frames[frameIndexAt(other, progress * otherDuration)];

    // 相对起飞点的位移，消除两段飞行起点坐标不同的影响
    const dn = mainFrame.p[0] - mainStart[0] - (otherFrame.p[0] - otherStart[0]);
    const de = mainFrame.p[1] - mainStart[1] - (otherFrame.p[1] - otherStart[1]);
    const dAlt = -mainFrame.p[2] + mainStart[2] - (-otherFrame.p[2] + otherStart[2]);

    const horizontal = Math.hypot(dn, de);
    maxHorizontal = Math.max(maxHorizontal, horizontal);
    sumHorizontal += horizontal;
    maxVertical = Math.max(maxVertical, Math.abs(dAlt));
    if (index === samples - 1) endHorizontal = horizontal;
  }

  return {
    maxHorizontalM: maxHorizontal,
    meanHorizontalM: sumHorizontal / samples,
    maxVerticalM: maxVertical,
    endHorizontalM: endHorizontal,
  };
}
