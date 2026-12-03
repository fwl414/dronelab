/**
 * 飞行事件流：把日志里的关键节点按时间排成一条可点击的时间线。
 *
 * 借鉴 CanaryGC 的事件流视图：告警之外，起飞、峰值高度、峰值速度、
 * 落地这些「飞行阶段事件」也一并列出，复盘时按时间顺序回看。
 */

import {
  speedAt,
  type TwinFlightAlert,
  type TwinFlightSummary,
  type TwinReplay,
} from './twinReplay';

export type FlightEventKind =
  | 'takeoff'
  | 'landing'
  | 'peak-altitude'
  | 'peak-speed'
  | TwinFlightAlert['code'];

export interface FlightEvent {
  t: number;
  kind: FlightEventKind;
  title: string;
  detail: string;
  level: 'info' | 'warn' | 'danger';
}

/** 离地判定阈值（米）：小于这个高度仍算在地面 */
const GROUND_ALT_M = 0.5;

export function buildFlightEvents(
  replay: TwinReplay,
  summary: TwinFlightSummary,
): FlightEvent[] {
  const frames = replay.frames;
  if (frames.length === 0) return [];

  const events: FlightEvent[] = [];

  const takeoffIndex = frames.findIndex((frame) => -frame.p[2] >= GROUND_ALT_M);
  if (takeoffIndex >= 0) {
    events.push({
      t: frames[takeoffIndex].t,
      kind: 'takeoff',
      title: takeoffIndex === 0 ? '起点已在空中' : '起飞离地',
      detail: `高度 ${(-frames[takeoffIndex].p[2]).toFixed(1)} m`,
      level: 'info',
    });
  }

  // 峰值高度与峰值速度各取一次，作为航段的中段标记
  let peakAltIndex = 0;
  let peakSpeedIndex = 0;
  let peakAlt = -frames[0].p[2];
  let peakSpeed = 0;
  frames.forEach((frame, index) => {
    const altitude = -frame.p[2];
    if (altitude > peakAlt) {
      peakAlt = altitude;
      peakAltIndex = index;
    }
    const speed = speedAt(replay, index).horizontal;
    if (speed > peakSpeed) {
      peakSpeed = speed;
      peakSpeedIndex = index;
    }
  });

  if (peakAlt >= 1) {
    events.push({
      t: frames[peakAltIndex].t,
      kind: 'peak-altitude',
      title: '峰值高度',
      detail: `${peakAlt.toFixed(1)} m`,
      level: 'info',
    });
  }
  if (peakSpeed >= 1) {
    events.push({
      t: frames[peakSpeedIndex].t,
      kind: 'peak-speed',
      title: '峰值速度',
      detail: `${peakSpeed.toFixed(1)} m/s`,
      level: 'info',
    });
  }

  // 末帧贴地且此前到过 2 m 以上，才认定为一次落地
  const lastAltitude = -frames[frames.length - 1].p[2];
  if (lastAltitude < 1 && peakAlt >= 2) {
    let landingIndex = frames.length - 1;
    for (let index = frames.length - 1; index >= 0; index -= 1) {
      if (-frames[index].p[2] >= GROUND_ALT_M) {
        landingIndex = index;
        break;
      }
    }
    events.push({
      t: frames[landingIndex].t,
      kind: 'landing',
      title: '落地',
      detail: `高度 ${(-frames[landingIndex].p[2]).toFixed(1)} m`,
      level: 'info',
    });
  }

  summary.alerts.forEach((alert) => {
    events.push({
      t: alert.t,
      kind: alert.code,
      title: alert.title,
      detail: alert.detail,
      level: alert.level,
    });
  });

  return events.sort((a, b) => a.t - b.t);
}
