/**
 * 机队能耗与电池健康。
 *
 * 借鉴 Open DroneLog 的「电池健康」视角：把每份真机日志按四路油门反推的功率
 * 积分成能量与放电量，再折算放电深度（DoD）与等效循环数。
 * 所有计算都在本地完成，日志不上传，和既有回放 / 对比用的是同一套模型。
 */

import { REAL_VEHICLES, type RealVehicleSpec } from '../data/realVehicle';
import { estimatePowerFromFrames, type TwinReplay } from './twinReplay';

export interface FlightEnergyRow {
  name: string;
  frames: number;
  durationS: number;
  /** 本架次累计放电量（Ah） */
  usedAh: number;
  /** 本架次累计能量（Wh） */
  energyWh: number;
  /** 放电深度 0..1，按电池标称容量折算 */
  dod: number;
  avgCurrentA: number;
  peakCurrentA: number;
  minVoltageV: number;
  /** 折算成完整充放循环的次数（Ah / 容量） */
  cycles: number;
}

/** 单份日志的能耗 / 电池指标 */
export function summarizeFlightEnergy(
  replay: TwinReplay,
  spec: RealVehicleSpec = REAL_VEHICLES[replay.vehicle],
): FlightEnergyRow {
  const power = estimatePowerFromFrames(replay.frames, spec);
  const capacityAh = Math.max(0.001, spec.battery.capacityMah / 1000);
  const durationS = Math.max(0.001, replay.durationS);

  // 功率对时间积分得到能量：P·dt 逐帧累加，和电流的库仑积分互相对照
  let energyWh = 0;
  power.points.forEach((point, index) => {
    if (index === 0) return;
    const dt = Math.max(0, point.t - power.points[index - 1].t);
    energyWh += (point.powerW * dt) / 3600;
  });

  return {
    name: replay.source,
    frames: replay.frames.length,
    durationS,
    usedAh: power.usedAh,
    energyWh,
    dod: Math.min(1, power.usedAh / capacityAh),
    avgCurrentA: (power.usedAh * 3600) / durationS,
    peakCurrentA: power.peakCurrentA,
    minVoltageV: Math.min(...power.points.map((point) => point.voltageV)),
    cycles: power.usedAh / capacityAh,
  };
}

export interface FleetEnergySummary {
  flights: number;
  durationS: number;
  energyWh: number;
  usedAh: number;
  peakCurrentA: number;
  minVoltageV: number;
  /** 每架次平均放电深度 */
  avgDod: number;
  /** 全部架次折算的等效循环数 */
  cycles: number;
}

/** 多架次汇总：总时长、总能量、峰值电流与平均放电深度 */
export function aggregateFleet(rows: FlightEnergyRow[]): FleetEnergySummary {
  if (rows.length === 0) {
    return {
      flights: 0,
      durationS: 0,
      energyWh: 0,
      usedAh: 0,
      peakCurrentA: 0,
      minVoltageV: 0,
      avgDod: 0,
      cycles: 0,
    };
  }
  return {
    flights: rows.length,
    durationS: rows.reduce((sum, row) => sum + row.durationS, 0),
    energyWh: rows.reduce((sum, row) => sum + row.energyWh, 0),
    usedAh: rows.reduce((sum, row) => sum + row.usedAh, 0),
    peakCurrentA: Math.max(...rows.map((row) => row.peakCurrentA)),
    minVoltageV: Math.min(...rows.map((row) => row.minVoltageV)),
    avgDod: rows.reduce((sum, row) => sum + row.dod, 0) / rows.length,
    cycles: rows.reduce((sum, row) => sum + row.cycles, 0),
  };
}
