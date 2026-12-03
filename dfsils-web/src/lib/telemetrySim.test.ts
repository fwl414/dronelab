import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEED,
  LINK_WARN,
  SERIES_LENGTH,
  VOLTAGE_WARN,
  buildSeries,
  deriveAlerts,
  recentMessages,
  sampleAt,
} from './telemetrySim';

describe('模拟遥测', () => {
  it('同一 tick 的采样点可复现，与调用次数无关', () => {
    const first = sampleAt(DEFAULT_SEED, 42);
    const second = sampleAt(DEFAULT_SEED, 42);
    expect(second).toEqual(first);
  });

  it('不同 tick 的姿态与时间会变化', () => {
    const first = sampleAt(DEFAULT_SEED, 0);
    const later = sampleAt(DEFAULT_SEED, 30);
    expect(later.time).toBe(15);
    expect(later.tick).toBe(30);
    expect(later.roll).not.toBe(first.roll);
  });

  it('电压与链路质量始终落在合理区间', () => {
    for (let tick = 0; tick < 300; tick += 1) {
      const sample = sampleAt(DEFAULT_SEED, tick);
      // 6S：满电约 25.0 V，放到 21.6 V 后回跳
      expect(sample.voltage).toBeGreaterThan(21.2);
      expect(sample.voltage).toBeLessThan(25.4);
      expect(sample.link).toBeGreaterThanOrEqual(62);
      expect(sample.link).toBeLessThanOrEqual(100);
    }
  });

  it('序列按采样间隔递增并保留固定长度', () => {
    const series = buildSeries(120);
    expect(series).toHaveLength(SERIES_LENGTH);
    expect(series[series.length - 1].tick).toBe(120);
    expect(series[0].tick).toBe(120 - SERIES_LENGTH + 1);
    for (let index = 1; index < series.length; index += 1) {
      expect(series[index].time - series[index - 1].time).toBeCloseTo(0.5, 5);
    }
  });

  it('tick 小于窗口长度时从 0 开始，不返回负数下标', () => {
    const series = buildSeries(3);
    expect(series).toHaveLength(4);
    expect(series[0].tick).toBe(0);
    expect(series[series.length - 1].tick).toBe(3);
  });
});

describe('告警与消息流', () => {
  it('电压与链路低于阈值时给出对应告警', () => {
    const alerts = deriveAlerts({
      roll: 1,
      pitch: 1,
      voltage: VOLTAGE_WARN - 0.5,
      link: LINK_WARN - 5,
    });

    expect(alerts.map((alert) => alert.key)).toEqual(['voltage', 'link']);
    expect(alerts[0].level).toBe('danger');
    expect(alerts[1].detail).toContain(String(LINK_WARN));
  });

  it('姿态角超过 20° 时补充姿态告警，正常区间不误报', () => {
    expect(deriveAlerts({ roll: 25, pitch: 0, voltage: 24, link: 95 })).toHaveLength(1);
    expect(deriveAlerts({ roll: 5, pitch: -4, voltage: 24, link: 95 })).toEqual([]);
  });

  it('消息流按到达新鲜度排序，并限制条数', () => {
    const messages = recentMessages(12, 4);

    expect(messages).toHaveLength(4);
    // 新鲜度升序：age 越小越靠前
    for (let index = 1; index < messages.length; index += 1) {
      expect(messages[index].age).toBeGreaterThanOrEqual(messages[index - 1].age);
    }
    expect(messages.every((message) => message.age < 8)).toBe(true);
  });
});
