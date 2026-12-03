/**
 * 回放通道分析：把 3D 航迹着色与曲线刷选串到同一套时间轴上。
 *
 * 借鉴 Data Comets 的做法：航迹颜色不再写死速度，而是由用户选择的通道
 * （速度 / 高度 / 油门）决定；在曲线上刷一段时间，3D 场景同步高亮该段。
 */

import type { TwinFrame, TwinReplay } from './twinReplay';

export type TrailChannel = 'speed' | 'altitude' | 'throttle';

export const TRAIL_CHANNELS: { key: TrailChannel; label: string; unit: string }[] = [
  { key: 'speed', label: '速度', unit: 'm/s' },
  { key: 'altitude', label: '高度', unit: 'm' },
  { key: 'throttle', label: '油门', unit: '%' },
];

/** 逐帧取通道值；速度按前后帧差分，油门取四路均值 */
export function channelSamples(frames: TwinFrame[], channel: TrailChannel): number[] {
  return frames.map((frame, index) => {
    if (channel === 'altitude') return -frame.p[2];
    if (channel === 'throttle') {
      return frame.m.reduce((sum, command) => sum + command, 0) / Math.max(1, frame.m.length);
    }
    const before = frames[Math.max(0, index - 1)];
    const after = frames[Math.min(frames.length - 1, index + 1)];
    const dt = Math.max(0.001, after.t - before.t);
    return Math.hypot(after.p[0] - before.p[0], after.p[1] - before.p[1]) / dt;
  });
}

/** 归一到 0..1；整段恒定时统一取 0.5，避免颜色全挤在一端 */
export function normalizeSamples(values: number[]): number[] {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  if (span < 1e-6) return values.map(() => 0.5);
  return values.map((value) => (value - min) / span);
}

/** 指针横向比例 → 对应采样点的时间，用于曲线点击定位 */
export function timeAtRatio(points: { t: number }[], ratio: number): number {
  if (points.length === 0) return 0;
  // 指针事件在部分环境拿不到 clientX，按起点处理，避免 NaN 下标
  if (!Number.isFinite(ratio)) return points[0].t;
  const clamped = Math.max(0, Math.min(1, ratio));
  const index = Math.round(clamped * (points.length - 1));
  return points[Math.max(0, Math.min(points.length - 1, index))].t;
}

/** 时间 → 曲线上的横向比例，用于画出刷选区间 */
export function ratioOfTime(points: { t: number }[], time: number): number {
  if (points.length < 2) return 0;
  let best = 0;
  let bestDelta = Number.POSITIVE_INFINITY;
  points.forEach((point, index) => {
    const delta = Math.abs(point.t - time);
    if (delta < bestDelta) {
      best = index;
      bestDelta = delta;
    }
  });
  return best / (points.length - 1);
}

export interface WindowSummary {
  frames: number;
  durationS: number;
  maxSpeedMs: number;
  maxAltitudeM: number;
  /** 四路油门均值的时间平均 */
  meanThrottle: number;
}

/**
 * 刷选窗口内的统计。两端点按包含处理，窗口倒置自动交换；
 * 窗口里没有帧时返回 null。
 */
export function summarizeWindow(
  replay: TwinReplay,
  fromS: number,
  toS: number,
): WindowSummary | null {
  const from = Math.min(fromS, toS);
  const to = Math.max(fromS, toS);
  const frames = replay.frames;
  const picked: { frame: TwinFrame; index: number }[] = [];
  frames.forEach((frame, index) => {
    if (frame.t >= from && frame.t <= to) picked.push({ frame, index });
  });
  if (picked.length === 0) return null;

  let maxSpeedMs = 0;
  let maxAltitudeM = 0;
  let throttleSum = 0;
  picked.forEach(({ frame, index }) => {
    const before = frames[Math.max(0, index - 1)];
    const after = frames[Math.min(frames.length - 1, index + 1)];
    const dt = Math.max(0.001, after.t - before.t);
    maxSpeedMs = Math.max(
      maxSpeedMs,
      Math.hypot(after.p[0] - before.p[0], after.p[1] - before.p[1]) / dt,
    );
    maxAltitudeM = Math.max(maxAltitudeM, -frame.p[2]);
    throttleSum += frame.m.reduce((sum, command) => sum + command, 0) / 4;
  });

  return {
    frames: picked.length,
    durationS: Math.max(0, picked[picked.length - 1].frame.t - picked[0].frame.t),
    maxSpeedMs,
    maxAltitudeM,
    meanThrottle: throttleSum / picked.length,
  };
}
