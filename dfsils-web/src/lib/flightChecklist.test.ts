import { describe, expect, it } from 'vitest';
import { buildChecklist, checklistVerdict } from './flightChecklist';
import type { TwinFlightSummary } from './twinReplay';

function summary(patch: Partial<TwinFlightSummary> = {}): TwinFlightSummary {
  return {
    frames: 100,
    durationS: 10,
    maxAltitudeM: 12,
    maxSpeedMs: 3,
    avgThrottle: 0.55,
    hoverRatio: 0.3,
    saturationS: 0,
    maxTiltDeg: 12,
    attitudeBreachS: 0,
    usedAh: 1.2,
    peakCurrentA: 30,
    minVoltageV: 23.4,
    alerts: [],
    ...patch,
  };
}

describe('飞行体检清单', () => {
  it('正常架次全部通过', () => {
    const items = buildChecklist(summary());
    expect(items).toHaveLength(6);
    expect(items.every((item) => item.status === 'pass')).toBe(true);
    expect(checklistVerdict(items)).toBe('pass');
  });

  it('电机饱和与姿态超限按累计时长分级', () => {
    const items = buildChecklist(
      summary({ saturationS: 1.2, attitudeBreachS: 0.4, maxTiltDeg: 41 }),
    );
    expect(items.find((item) => item.id === 'motor')?.status).toBe('warn');
    expect(items.find((item) => item.id === 'attitude')?.status).toBe('warn');

    const severe = buildChecklist(summary({ saturationS: 3, attitudeBreachS: 2 }));
    expect(severe.find((item) => item.id === 'motor')?.status).toBe('fail');
    expect(severe.find((item) => item.id === 'attitude')?.status).toBe('fail');
    expect(checklistVerdict(severe)).toBe('fail');
  });

  it('下降告警与低电压会拉低结论', () => {
    const items = buildChecklist(
      summary({
        minVoltageV: 21.8,
        alerts: [
          {
            t: 4.2,
            index: 10,
            level: 'danger',
            code: 'descent',
            title: '下降过快',
            detail: '3.1 m/s',
          },
        ],
      }),
    );
    expect(items.find((item) => item.id === 'descent')?.status).toBe('fail');
    expect(items.find((item) => item.id === 'descent')?.value).toContain('4.2 s');
    expect(items.find((item) => item.id === 'voltage')?.status).toBe('fail');
    expect(checklistVerdict(items)).toBe('fail');
  });

  it('采样率不足时给出注意或不合格', () => {
    const low = buildChecklist(summary({ frames: 60, durationS: 10 }));
    expect(low.find((item) => item.id === 'sampling')?.status).toBe('warn');
    const tiny = buildChecklist(summary({ frames: 30, durationS: 10 }));
    expect(tiny.find((item) => item.id === 'sampling')?.status).toBe('fail');
  });
});
