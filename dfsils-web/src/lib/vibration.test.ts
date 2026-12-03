import { describe, expect, it } from 'vitest';
import { analyzeVibration, angularRates } from './vibration';
import type { TwinFrame } from './twinReplay';

/** 绕 X 轴旋转 angleRad 的四元数 */
function rollQuat(angleRad: number): [number, number, number, number] {
  return [Math.cos(angleRad / 2), Math.sin(angleRad / 2), 0, 0];
}

function frame(t: number, q: TwinFrame['q']): TwinFrame {
  return { t, p: [0, 0, -5], q, m: [0.5, 0.5, 0.5, 0.5] };
}

describe('姿态角速率', () => {
  it('90° / 秒的匀速横滚给出约 90 deg/s，首帧为 0', () => {
    const frames = [
      frame(0, rollQuat(0)),
      frame(1, rollQuat(Math.PI / 2)),
      frame(2, rollQuat(Math.PI)),
    ];
    const rates = angularRates(frames);
    expect(rates[0]).toBe(0);
    expect(rates[1]).toBeCloseTo(90, 4);
    expect(rates[2]).toBeCloseTo(90, 4);
  });

  it('帧间隔不同也能得到同一角速率', () => {
    const frames = [frame(0, rollQuat(0)), frame(0.5, rollQuat(Math.PI / 4))];
    expect(angularRates(frames)[1]).toBeCloseTo(90, 4);
  });
});

describe('振动频谱', () => {
  it('把正弦调制的角速率还原成对应主频', () => {
    const sampleHz = 20;
    const durationS = 4;
    const signalHz = 4;
    const amplitudeDeg = 5;
    const frames: TwinFrame[] = [];
    // θ(t) = A·(1 - cos(2πft)) → 角速率 = 2πfA·sin(2πft)
    for (let index = 0; index <= durationS * sampleHz; index += 1) {
      const t = index / sampleHz;
      const angle = ((amplitudeDeg * Math.PI) / 180) * (1 - Math.cos(2 * Math.PI * signalHz * t));
      frames.push(frame(t, rollQuat(angle)));
    }

    const analysis = analyzeVibration(frames);
    expect(analysis).not.toBeNull();
    expect(analysis?.sampleHz).toBeCloseTo(sampleHz, 6);
    // 频点间隔约 0.25 Hz，主频允许偏差一个频点
    expect(Math.abs((analysis?.dominantHz ?? 0) - signalHz)).toBeLessThan(0.6);
    expect(analysis?.peakDps ?? 0).toBeGreaterThan(90);
    expect(analysis?.magnitudes.length).toBeGreaterThan(0);
    expect(Math.max(...(analysis?.magnitudes ?? [0]))).toBeCloseTo(1, 6);
  });

  it('帧数不足或时长为零时返回 null', () => {
    expect(analyzeVibration([frame(0, rollQuat(0))])).toBeNull();
    const sameTime = Array.from({ length: 10 }, (_, index) => frame(0, rollQuat(index / 10)));
    expect(analyzeVibration(sameTime)).toBeNull();
  });
});
