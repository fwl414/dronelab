import { describe, expect, it } from 'vitest';
import { buildFlightReport } from './flightReport';
import { analyzeTwinFlight, estimateTwinPower, type TwinReplay } from './twinReplay';

function makeReplay(source = 'test.jsonl'): TwinReplay {
  return {
    schema: 'aeromind.replay/1',
    source,
    vehicle: 'high',
    durationS: 2,
    maxAltitudeM: 10,
    maxSpeedMs: 2,
    frames: [
      { t: 0, p: [0, 0, -10], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
      { t: 1, p: [0, 0, -10], q: [1, 0, 0, 0], m: [1, 1, 1, 1] },
      { t: 2, p: [0, 0, -10], q: [1, 0, 0, 0], m: [0.5, 0.5, 0.5, 0.5] },
    ],
  };
}

describe('飞行复盘报告', () => {
  it('包含关键指标、告警与打印入口', () => {
    const replay = makeReplay();
    const summary = analyzeTwinFlight(replay);
    const power = estimateTwinPower(replay);
    const html = buildFlightReport(
      { replay, summary, power, variantLabel: '高性能款' },
      new Date(2026, 10, 16, 21, 30),
    );

    expect(html).toContain('飞行复盘报告');
    expect(html).toContain('高性能款');
    expect(html).toContain('最大高度');
    expect(html).toContain('10.0 m');
    expect(html).toContain('2026-11-16 21:30');
    // 满油门帧触发一次饱和告警，报告里应有告警表与危险标记
    expect(summary.alerts.some((alert) => alert.code === 'saturation')).toBe(true);
    expect(html).toContain('电机饱和');
    expect(html).toContain('class="danger"');
    expect(html).toContain('打印 / 另存为 PDF');
    // 自包含：不引用任何外部资源
    expect(html).not.toContain('http://');
    expect(html).not.toContain('https://');
  });

  it('可选的体检清单与振动频谱会写进报告', () => {
    const replay = makeReplay();
    const html = buildFlightReport({
      replay,
      summary: analyzeTwinFlight(replay),
      power: estimateTwinPower(replay),
      variantLabel: '高性能款',
      checklist: [
        {
          id: 'motor',
          label: '电机饱和',
          status: 'warn',
          value: '0.4 s',
          hint: '任一桨指令 >95% 的累计时长',
        },
      ],
      vibration: {
        sampleHz: 20,
        peakDps: 80,
        rmsDps: 30,
        dominantHz: 4,
        freqs: [1, 2, 3, 4],
        magnitudes: [0.1, 0.2, 0.3, 1],
      },
    });

    expect(html).toContain('体检清单');
    expect(html).toContain('电机饱和');
    expect(html).toContain('振动频谱（由姿态差分估计）');
    expect(html).toContain('主频 4.0 Hz');
  });

  it('日志名里的 HTML 会被转义，避免报告页注入', () => {
    const replay = makeReplay('<img src=x onerror=alert(1)>.jsonl');
    const html = buildFlightReport({
      replay,
      summary: analyzeTwinFlight(replay),
      power: estimateTwinPower(replay),
      variantLabel: '高性能款',
    });

    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });
});
