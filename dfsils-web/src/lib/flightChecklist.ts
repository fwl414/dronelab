/**
 * 飞行体检清单：把复盘摘要压成几条「合格 / 注意 / 不合格」，
 * 让学员先看结论，再回到曲线上找证据。
 *
 * 阈值参考 Flight Review 的飞行体检思路，但只用日志里有的量：
 * 电机饱和、姿态超限、下降速率、反推电压、悬停占比与采样完整度。
 */

import type { TwinFlightSummary } from './twinReplay';

export type CheckStatus = 'pass' | 'warn' | 'fail';

export interface ChecklistItem {
  id: string;
  label: string;
  status: CheckStatus;
  /** 当前架次的读数 */
  value: string;
  /** 判定依据 */
  hint: string;
}

/** 取最差的一条作为整份日志的结论 */
export function checklistVerdict(items: ChecklistItem[]): CheckStatus {
  if (items.some((item) => item.status === 'fail')) return 'fail';
  if (items.some((item) => item.status === 'warn')) return 'warn';
  return 'pass';
}

export function buildChecklist(summary: TwinFlightSummary): ChecklistItem[] {
  const fps = summary.frames / Math.max(0.001, summary.durationS);
  const descentAlerts = summary.alerts.filter((alert) => alert.code === 'descent');
  const descentDanger = descentAlerts.find((alert) => alert.level === 'danger');
  const descentWarn = descentAlerts.find((alert) => alert.level === 'warn');
  const descent = descentDanger ?? descentWarn;

  return [
    {
      id: 'motor',
      label: '电机饱和',
      status:
        summary.saturationS <= 0 ? 'pass' : summary.saturationS < 2 ? 'warn' : 'fail',
      value: `${summary.saturationS.toFixed(1)} s`,
      hint: '任一桨指令 >95% 的累计时长',
    },
    {
      id: 'attitude',
      label: '姿态超限',
      status:
        summary.attitudeBreachS > 0
          ? summary.attitudeBreachS < 1
            ? 'warn'
            : 'fail'
          : summary.maxTiltDeg > 25
            ? 'warn'
            : 'pass',
      value: `${summary.attitudeBreachS.toFixed(1)} s · 峰值 ${summary.maxTiltDeg.toFixed(0)}°`,
      hint: '倾斜 >35° 的累计时长',
    },
    {
      id: 'descent',
      label: '下降速率',
      status: descentDanger ? 'fail' : descent ? 'warn' : 'pass',
      value: descent ? `${descent.t.toFixed(1)} s ${descent.detail}` : '未触发',
      hint: '垂直下降 >1.8 m/s 预警、>2.8 m/s 危险',
    },
    {
      id: 'voltage',
      label: '反推电压',
      status:
        summary.minVoltageV >= 22.4 ? 'pass' : summary.minVoltageV >= 22 ? 'warn' : 'fail',
      value: `${summary.minVoltageV.toFixed(2)} V`,
      hint: '按四路油门与 6S 电池模型反推的最低端电压',
    },
    {
      id: 'hover',
      label: '悬停占比',
      status:
        summary.hoverRatio >= 0.2 ? 'pass' : summary.hoverRatio >= 0.05 ? 'warn' : 'fail',
      value: `${(summary.hoverRatio * 100).toFixed(0)}%`,
      hint: '油门落在悬停点 ±3% 的时间占比',
    },
    {
      id: 'sampling',
      label: '采样完整度',
      status: fps >= 8 ? 'pass' : fps >= 5 ? 'warn' : 'fail',
      value: `${fps.toFixed(1)} Hz · ${summary.frames} 帧`,
      hint: '采样率低于 5 Hz 时曲线与频谱都不可靠',
    },
  ];
}
