/**
 * 振动频谱：日志里没有 IMU，这里用相邻帧的姿态差分估计总角速率，
 * 再对均匀重采样后的序列做 DFT，给出主频与峰值。
 *
 * 借鉴 Flight Review 的「振动频谱」视图：不声称是实测振动，
 * 只回答「这段飞行里机体抖动集中在哪个频率」，用于对比不同架次。
 */

import type { TwinFrame } from './twinReplay';

/** 两帧之间的相对旋转角（弧度）：q_rel = conj(prev) * cur */
function deltaAngleRad(prev: TwinFrame['q'], cur: TwinFrame['q']): number {
  const [w1, x1, y1, z1] = prev;
  const [w2, x2, y2, z2] = cur;
  const w = w1 * w2 + x1 * x2 + y1 * y2 + z1 * z2;
  const x = w1 * x2 - x1 * w2 - y1 * z2 + z1 * y2;
  const y = w1 * y2 + x1 * z2 - y1 * w2 - z1 * x2;
  const z = w1 * z2 - x1 * y2 + y1 * x2 - z1 * w2;
  // atan2 比 acos 在小角度下更稳，低采样率日志也不会丢精度
  return 2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w));
}

/** 相邻帧姿态差分得到总角速率（deg/s），首帧记 0 */
export function angularRates(frames: TwinFrame[]): number[] {
  return frames.map((frame, index) => {
    if (index === 0) return 0;
    const prev = frames[index - 1];
    const dt = Math.max(0.001, frame.t - prev.t);
    return ((deltaAngleRad(prev.q, frame.q) * 180) / Math.PI) / dt;
  });
}

export interface VibrationAnalysis {
  /** 重采样后的采样率（Hz） */
  sampleHz: number;
  /** 角速率峰值（deg/s） */
  peakDps: number;
  /** 角速率均方根（deg/s） */
  rmsDps: number;
  /** 幅值最大的频率（Hz） */
  dominantHz: number;
  freqs: number[];
  /** 归一化幅值 0..1 */
  magnitudes: number[];
}

/**
 * 角速率 → 频谱。
 *
 * 先把变间隔日志线性插值到固定采样率，去均值并加 Hann 窗，
 * 再取前 bins 个频点的 DFT 幅值。帧数太少或时长为 0 时返回 null。
 */
export function analyzeVibration(
  frames: TwinFrame[],
  bins = 24,
  targetHz = 20,
): VibrationAnalysis | null {
  if (frames.length < 8) return null;
  const rates = angularRates(frames);
  const start = frames[0].t;
  const duration = frames[frames.length - 1].t - start;
  if (!(duration > 0)) return null;

  // 日志本身可能只有 4~10 Hz，重采样率不超过原始平均帧率
  const sampleHz = Math.min(targetHz, Math.max(4, frames.length / duration));
  const count = Math.floor(duration * sampleHz) + 1;
  if (count < 8) return null;

  // 按时间线性插值到均匀采样，避免变间隔把高频搬移
  const uniform: number[] = [];
  let cursor = 0;
  for (let index = 0; index < count; index += 1) {
    const t = start + index / sampleHz;
    while (cursor < frames.length - 2 && frames[cursor + 1].t < t) cursor += 1;
    const left = frames[cursor];
    const right = frames[Math.min(cursor + 1, frames.length - 1)];
    const span = Math.max(1e-6, right.t - left.t);
    const ratio = Math.max(0, Math.min(1, (t - left.t) / span));
    const leftRate = rates[cursor];
    const rightRate = rates[Math.min(cursor + 1, rates.length - 1)];
    uniform.push(leftRate + (rightRate - leftRate) * ratio);
  }

  const mean = uniform.reduce((sum, value) => sum + value, 0) / uniform.length;
  const windowed = uniform.map(
    (value, index) =>
      (value - mean) *
      (0.5 - 0.5 * Math.cos((2 * Math.PI * index) / Math.max(1, uniform.length - 1))),
  );

  const limit = Math.max(1, Math.min(bins, Math.floor(uniform.length / 2) - 1));
  const freqs: number[] = [];
  const raw: number[] = [];
  for (let k = 1; k <= limit; k += 1) {
    let real = 0;
    let imaginary = 0;
    for (let n = 0; n < windowed.length; n += 1) {
      const angle = (2 * Math.PI * k * n) / windowed.length;
      real += windowed[n] * Math.cos(angle);
      imaginary -= windowed[n] * Math.sin(angle);
    }
    freqs.push((k * sampleHz) / uniform.length);
    raw.push(Math.hypot(real, imaginary));
  }

  const peakMagnitude = Math.max(...raw, 1e-6);
  const dominantIndex = raw.indexOf(Math.max(...raw));
  const rmsDps = Math.sqrt(
    rates.reduce((sum, value) => sum + value * value, 0) / rates.length,
  );

  return {
    sampleHz,
    peakDps: Math.max(...rates),
    rmsDps,
    dominantHz: freqs[dominantIndex] ?? 0,
    freqs,
    magnitudes: raw.map((value) => value / peakMagnitude),
  };
}
