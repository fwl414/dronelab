/**
 * 数据流页面的模拟遥测。
 *
 * 不连接真实飞控：按固定种子生成可复现的曲线，便于截图对比与测试。
 * 每个采样点只依赖 (seed, tick)，因此暂停、继续与重置都不会产生随机漂移。
 *
 * 电压按真机 6S 10000 mAh 电池建模：满电 25.2 V，放到 21.6 V 视为空电，
 * 不再使用早期示意机体的 4S 区间。
 */

import { VOLTAGE_FULL_6S, VOLTAGE_WARN_6S } from '../data/realVehicle';

export interface TelemetrySample {
  tick: number;
  /** 采样时刻（秒），2Hz */
  time: number;
  /** 横滚角（度） */
  roll: number;
  /** 俯仰角（度） */
  pitch: number;
  /** 电池电压（伏） */
  voltage: number;
  /** 链路质量（百分比） */
  link: number;
}

/** 采样间隔：2Hz，和常见遥测数据流保持同一量级 */
export const SAMPLE_INTERVAL_S = 0.5;
/** 曲线保留的采样点数量 */
export const SERIES_LENGTH = 60;
/** 固定种子：默认曲线在每次刷新后保持一致 */
export const DEFAULT_SEED = 20261103;

/** 32 位整数哈希，把 (seed, tick, salt) 映射为 0–1 的伪随机数 */
function noise(seed: number, tick: number, salt: number): number {
  let value = (seed ^ (tick * 0x9e3779b9) ^ (salt * 0x85ebca6b)) >>> 0;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  return (value >>> 0) / 0x100000000;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round1 = (value: number): number => Math.round(value * 10) / 10;

/** 生成第 tick 个采样点：姿态做低频摆动，电压缓慢下降，链路偶发抖动 */
export function sampleAt(seed: number, tick: number): TelemetrySample {
  const time = tick * SAMPLE_INTERVAL_S;
  const roll =
    5.4 * Math.sin(time * 0.42) +
    1.7 * Math.sin(time * 1.1 + 0.7) +
    (noise(seed, tick, 1) - 0.5) * 2.4;
  const pitch =
    3.6 * Math.sin(time * 0.31 + 0.9) +
    1.1 * Math.sin(time * 0.95) +
    (noise(seed, tick, 2) - 0.5) * 1.8;
  // 6S 电池：从接近满电 25.0 V 线性放到 21.6 V，每 120 个采样点后回跳一次，模拟换电
  const cycle = (tick % 120) / 120;
  const voltage =
    VOLTAGE_FULL_6S -
    0.2 -
    3.4 * cycle -
    0.05 * Math.sin(time / 9) +
    (noise(seed, tick, 3) - 0.5) * 0.06;
  const jitter = noise(seed, tick, 4);
  const link =
    94 -
    5.5 * Math.sin(time * 0.18) -
    (jitter > 0.82 ? (jitter - 0.82) * 260 : 0) +
    (noise(seed, tick, 5) - 0.5) * 2;

  return {
    tick,
    time: round1(time),
    roll: round1(roll),
    pitch: round1(pitch),
    voltage: round1(voltage),
    link: round1(clamp(link, 62, 100)),
  };
}

/** 取 [endTick - count + 1, endTick] 区间内的采样序列，不足时从 0 开始 */
export function buildSeries(
  endTick: number,
  count = SERIES_LENGTH,
  seed = DEFAULT_SEED,
): TelemetrySample[] {
  const start = Math.max(0, endTick - count + 1);
  const samples: TelemetrySample[] = [];
  for (let tick = start; tick <= endTick; tick += 1) {
    samples.push(sampleAt(seed, tick));
  }
  return samples;
}

/* ------------------------------ 告警与消息流 ------------------------------ */

/** 低电量告警线：6S 整包 22.0 V（单体约 3.67 V），与真机参数同源 */
export const VOLTAGE_WARN = VOLTAGE_WARN_6S;
/** 链路质量告警线（百分比） */
export const LINK_WARN = 70;

export interface TelemetryAlert {
  key: string;
  level: 'warn' | 'danger';
  title: string;
  detail: string;
}

/** 根据一个采样点推导告警，供模拟与实时模式共用 */
export function deriveAlerts(
  sample: Pick<TelemetrySample, 'roll' | 'pitch' | 'voltage' | 'link'>,
): TelemetryAlert[] {
  const alerts: TelemetryAlert[] = [];
  if (sample.voltage < VOLTAGE_WARN) {
    alerts.push({
      key: 'voltage',
      level: 'danger',
      title: '电池电压低于告警线',
      detail: `${sample.voltage.toFixed(1)} V < ${VOLTAGE_WARN.toFixed(1)} V，应尽快返航`,
    });
  }
  if (sample.link < LINK_WARN) {
    alerts.push({
      key: 'link',
      level: 'warn',
      title: '链路质量下降',
      detail: `当前 ${sample.link.toFixed(0)}%，低于 ${LINK_WARN}%`,
    });
  }
  if (Math.abs(sample.roll) > 20 || Math.abs(sample.pitch) > 20) {
    alerts.push({
      key: 'attitude',
      level: 'warn',
      title: '姿态角偏大',
      detail: `Roll ${sample.roll.toFixed(1)}° / Pitch ${sample.pitch.toFixed(1)}°`,
    });
  }
  return alerts;
}

/** 拓扑节点在模拟模式下的消息流；interval 越小出现越频繁 */
export const MAVLINK_MESSAGES = [
  { name: 'HEARTBEAT', node: 'fc', interval: 1, detail: '1 Hz · 系统状态与飞行模式' },
  { name: 'ATTITUDE', node: 'fc', interval: 1, detail: '2 Hz · 姿态角与角速率' },
  { name: 'HIGHRES_IMU', node: 'fc', interval: 1, detail: '10 Hz · 原始 IMU 数据' },
  { name: 'GPS_RAW_INT', node: 'gps', interval: 2, detail: '1 Hz · 星数与定位质量' },
  { name: 'RC_CHANNELS', node: 'rc', interval: 2, detail: '1 Hz · 遥控通道' },
  { name: 'BATTERY_STATUS', node: 'power', interval: 4, detail: '0.5 Hz · 电压与电流' },
  { name: 'COMMAND_LONG', node: 'gcs', interval: 8, detail: '按需 · 地面站指令' },
  { name: 'DShot 回传', node: 'esc', interval: 2, detail: '1 Hz · 转速与温度' },
] as const;

export interface RecentMessage {
  name: string;
  node: string;
  detail: string;
  /** 距离当前 tick 已经过去的采样数，0 表示本帧刚到达 */
  age: number;
}

/** 按 tick 计算最近到达的几条消息，结果确定、便于测试 */
export function recentMessages(tick: number, limit = 6): RecentMessage[] {
  return MAVLINK_MESSAGES.map((message) => ({
    name: message.name,
    node: message.node,
    detail: message.detail,
    age: tick % message.interval,
  }))
    .sort((a, b) => a.age - b.age)
    .slice(0, limit);
}
