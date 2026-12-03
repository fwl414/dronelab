import {
  BATTERY_PACK,
  FC_BEC,
  PART_MAP,
  POWER_PROFILES,
  type PlacedPart,
  type PowerRail,
  type Wire,
} from '../data/wiringParts';
import { buildPowerTopology } from './powerTopology';

/** 5V 经 BEC 转换时的效率 */
const BEC_EFFICIENCY = 0.85;
/** 电池可用容量比例，留出低压保护余量 */
const USABLE_RATIO = 0.8;

export interface PowerLoad {
  instanceId: string;
  partId: string;
  name: string;
  rail: PowerRail;
  /** 实际供电来源：飞控 BEC / 图传 5V 输出 / 电池 VBAT */
  source: 'fc' | 'vtx' | 'battery';
  typicalA: number;
  peakA: number;
}

export interface PowerBudget {
  batteryPresent: boolean;
  batteryConnected: boolean;
  loads: PowerLoad[];
  /** 5V 轨典型 / 峰值电流 */
  fiveVoltA: number;
  fiveVoltPeakA: number;
  /** 电池 VBAT 轨典型 / 峰值电流 */
  vbatA: number;
  vbatPeakA: number;
  /** 折算到电池端的典型 / 峰值电流（含 BEC 损耗） */
  batteryA: number;
  batteryPeakA: number;
  /** 飞控 BEC 负载率 0–1+ */
  becUsage: number;
  /** 航电续航（分钟，不含动力电机） */
  flightMinutes: number;
  warnings: string[];
}

const emptyBudget = (): PowerBudget => ({
  batteryPresent: false,
  batteryConnected: false,
  loads: [],
  fiveVoltA: 0,
  fiveVoltPeakA: 0,
  vbatA: 0,
  vbatPeakA: 0,
  batteryA: 0,
  batteryPeakA: 0,
  becUsage: 0,
  flightMinutes: 0,
  warnings: [],
});

/**
 * 电池负载计算：
 * 1. 从电池正极出发得到 VBAT 连通集合，从飞控 5V / 图传 5V OUT 出发得到 5V 连通集合；
 * 2. 只统计真正接到电源轨的配件，避免“摆上画布就算功耗”；
 * 3. 5V 负载按 BEC 效率折算到电池端，输出 BEC 余量与航电续航。
 */
export function computePowerBudget(parts: PlacedPart[], wires: Wire[]): PowerBudget {
  const battery = parts.find((part) => part.partId === 'battery');
  if (!battery) {
    return { ...emptyBudget(), warnings: ['未放置电池，无法计算负载与续航'] };
  }

  const topology = buildPowerTopology(parts, wires);
  if (!topology.batteryConnected) {
    return {
      ...emptyBudget(),
      batteryPresent: true,
      batteryConnected: false,
      warnings: ['电池未接入电路：正负极需全部连接到 XT60'],
    };
  }

  const { vbatKeys, gndKeys, activeFc, fcFiveKeys, vtxFiveKeys, buzKeys } = topology;

  const loads: PowerLoad[] = [];
  parts.forEach((placed) => {
    const profile = POWER_PROFILES[placed.partId];
    const spec = PART_MAP[placed.partId];
    if (!profile || !spec) return;

    let powered = false;
    let source: PowerLoad['source'] = 'battery';
    if (placed.partId === 'fc') {
      powered = activeFc.some((part) => part.instanceId === placed.instanceId);
      source = 'fc';
    } else if (profile.rail === 'VBAT') {
      powered = spec.pads.some(
        (pad) => pad.net === 'VBAT' && vbatKeys.has(`${placed.instanceId}:${pad.id}`),
      );
    } else if (profile.powerNets?.includes('BUZZ_P')) {
      powered = spec.pads.some(
        (pad) => pad.net === 'BUZZ_P' && buzKeys.has(`${placed.instanceId}:${pad.id}`),
      );
      source = 'fc';
    } else {
      const pads = spec.pads.filter((pad) => (profile.powerNets ?? ['5V']).includes(pad.net));
      const fromFc = pads.some((pad) => fcFiveKeys.has(`${placed.instanceId}:${pad.id}`));
      const fromVtx = pads.some((pad) => vtxFiveKeys.has(`${placed.instanceId}:${pad.id}`));
      powered = fromFc || fromVtx;
      source = fromFc ? 'fc' : 'vtx';
    }

    const grounds = spec.pads.filter((pad) => pad.net === 'GND');
    const grounded =
      grounds.length === 0 ||
      grounds.some((pad) => gndKeys.has(`${placed.instanceId}:${pad.id}`));
    if (!powered || !grounded) return;
    loads.push({
      instanceId: placed.instanceId,
      partId: placed.partId,
      name: spec.name,
      rail: profile.rail,
      source,
      typicalA: profile.typicalA,
      peakA: profile.peakA,
    });
  });

  const sum = (rail: PowerRail, key: 'typicalA' | 'peakA') =>
    Number(
      loads
        .filter((load) => load.rail === rail)
        .reduce((total, load) => total + load[key], 0)
        .toFixed(3),
    );

  const fiveVoltA = sum('5V', 'typicalA');
  const fiveVoltPeakA = sum('5V', 'peakA');
  const vbatA = sum('VBAT', 'typicalA');
  const vbatPeakA = sum('VBAT', 'peakA');
  // 只有飞控 BEC 供出的 5V 负载才占用 BEC 余量，图传 5V OUT 不算。
  const becA = Number(
    loads
      .filter((load) => load.source === 'fc' && load.rail === '5V')
      .reduce((total, load) => total + load.typicalA, 0)
      .toFixed(3),
  );

  const convert = (amps: number) =>
    (amps * FC_BEC.voltageV) / (BATTERY_PACK.nominalV * BEC_EFFICIENCY);
  const batteryA = Number((vbatA + convert(fiveVoltA)).toFixed(3));
  const batteryPeakA = Number((vbatPeakA + convert(fiveVoltPeakA)).toFixed(3));
  const becUsage = Number((becA / FC_BEC.maxA).toFixed(3));

  const warnings: string[] = [];
  if (loads.length === 0) {
    warnings.push('没有检测到已供电的负载，检查电池、飞控 BAT 与 5V / VBAT 接线');
  }
  if (becA > FC_BEC.maxA) {
    warnings.push(
      `飞控 BEC 5V 负载 ${becA.toFixed(2)}A 超过 ${FC_BEC.maxA}A，建议外接 BEC`,
    );
  }
  if (batteryPeakA > BATTERY_PACK.maxDischargeA) {
    warnings.push(
      `峰值 ${batteryPeakA.toFixed(1)}A 超过电池 ${BATTERY_PACK.maxCRate}C 放电能力`,
    );
  }
  if (loads.length > 0 && batteryA < 0.01) {
    warnings.push('电池端电流接近 0，检查电调与图传的 VBAT 接线');
  }

  return {
    batteryPresent: true,
    batteryConnected: true,
    loads,
    fiveVoltA,
    fiveVoltPeakA,
    vbatA,
    vbatPeakA,
    batteryA,
    batteryPeakA,
    becUsage,
    flightMinutes:
      batteryA > 0.01
        ? Math.round(((BATTERY_PACK.capacityAh * USABLE_RATIO) / batteryA) * 60)
        : 0,
    warnings,
  };
}
