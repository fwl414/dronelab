/**
 * 飞行参数 diff：把主日志与对比日志的复盘指标并排比较。
 *
 * 借鉴 CanaryGC 的参数 diff：日志里没有固件参数表，这里对比同一套
 * 由日志推导出的飞行参数，回答「这次和上次差在哪」。
 */

import type { TwinFlightSummary } from './twinReplay';

export interface ParamDiffRow {
  key: string;
  label: string;
  unit: string;
  digits: number;
  /** 主日志 */
  a: number;
  /** 对比日志 */
  b: number;
  /** b - a */
  delta: number;
}

function row(
  key: string,
  label: string,
  unit: string,
  digits: number,
  a: number,
  b: number,
): ParamDiffRow {
  return { key, label, unit, digits, a, b, delta: b - a };
}

export function diffFlightParams(
  main: TwinFlightSummary,
  other: TwinFlightSummary,
): ParamDiffRow[] {
  return [
    row('duration', '时长', 's', 1, main.durationS, other.durationS),
    row('altitude', '最大高度', 'm', 1, main.maxAltitudeM, other.maxAltitudeM),
    row('speed', '最大速度', 'm/s', 1, main.maxSpeedMs, other.maxSpeedMs),
    row('throttle', '平均油门', '%', 0, main.avgThrottle * 100, other.avgThrottle * 100),
    row('hover', '悬停占比', '%', 0, main.hoverRatio * 100, other.hoverRatio * 100),
    row('saturation', '电机饱和', 's', 1, main.saturationS, other.saturationS),
    row('attitude', '姿态超限', 's', 1, main.attitudeBreachS, other.attitudeBreachS),
    row('current', '峰值电流', 'A', 1, main.peakCurrentA, other.peakCurrentA),
    row('voltage', '最低电压', 'V', 2, main.minVoltageV, other.minVoltageV),
  ];
}
