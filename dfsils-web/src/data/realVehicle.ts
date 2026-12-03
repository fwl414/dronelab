/**
 * 真机实测参数（来源：F:\jianmo\models\*）。
 *
 * 数值全部来自飞控日志标定与实物称重，不是示意值：
 * - 质量、悬停油门与功率取自 PX4 ulog 的悬停窗口统计；
 * - 机架尺寸来自手机 AR 测量（±2-3 cm）；
 * - 电池为 6S 10000 mAh，满电 25.2 V、单体放到 3.6 V 即 21.6 V。
 *
 * 页面上的指标卡、告警阈值与回放数据都以这里为单一数据源，
 * 避免再出现 4S 电压区间混进 6S 真机的情况。
 */

export type RealVehicleKey = 'high' | 'low';

export interface RealVehicleSpec {
  key: RealVehicleKey;
  label: string;
  /** 整机起飞重量（kg） */
  massKg: number;
  /** 称重误差范围 */
  massRangeKg: [number, number];
  /** 对角电机距（m），与中心到电机臂长互为 2 倍 */
  diagonalM: number;
  /** 相邻电机距（m） */
  adjacentSpanM: number;
  /** 桨径（m） */
  propDiameterM: number;
  /** 机架与动力 */
  airframe: {
    layout: string;
    armLengthM: number;
    motorPoles: number;
    escModel: string;
    motorModel: string;
    motorKv: number;
  };
  /** 电子设备 */
  avionics: {
    flightController: string;
    powerModule: string;
    powerModuleContinuousA: number;
    rcLink: string;
    telemetryLink: string;
  };
  /** 6S 电池 */
  battery: {
    cellsSeries: number;
    capacityMah: number;
    energyWh: number;
    packFullV: number;
    packNominalV: number;
    packEmptyV: number;
    connector: string;
  };
  /** 日志标定的悬停工况 */
  hover: {
    /** 归一化悬停油门 0..1 */
    throttle: number;
    /** 四路电机命令均值 */
    motorCommand: number;
    powerW: number;
    voltageV: number;
    currentA: number;
    /** 放到 80% DOD 的实用续航（min） */
    endurance80Min: number;
    /** 放到 100% DOD 的理论上限（min） */
    endurance100Min: number;
  };
  thrust: {
    /** 推重比 */
    toWeight: number;
    maxTotalN: number;
    maxPerRotorN: number;
  };
  /** 参与标定的飞行日志概况 */
  logs: {
    used: number;
    flightSeconds: number;
    maxAltitudeM: number;
    maxSpeedMs: number;
  };
  /** 二次项阻力系数 k（N/(m/s)^2） */
  dragK: number;
}

export const REAL_VEHICLES: Record<RealVehicleKey, RealVehicleSpec> = {
  high: {
    key: 'high',
    label: '高性能款',
    massKg: 5.1,
    massRangeKg: [5.0, 5.2],
    diagonalM: 0.64,
    adjacentSpanM: 0.54,
    propDiameterM: 0.36,
    airframe: {
      layout: 'quad_x',
      armLengthM: 0.32,
      motorPoles: 14,
      escModel: 'Hobbywing XRotor 40A',
      motorModel: 'YUAN H X4120II',
      motorKv: 400,
    },
    avionics: {
      flightController: 'CUAV X25 EVO',
      powerModule: 'PMU 2 Lite',
      powerModuleContinuousA: 120,
      rcLink: '2.4G 遥控 + SBUS/CRSF',
      telemetryLink: '数传 / 4G',
    },
    battery: {
      cellsSeries: 6,
      capacityMah: 10000,
      energyWh: 222,
      packFullV: 25.2,
      packNominalV: 22.2,
      packEmptyV: 21.6,
      connector: 'XT90',
    },
    hover: {
      throttle: 0.5169,
      motorCommand: 0.5132,
      powerW: 694.2,
      voltageV: 22.62,
      currentA: 30.69,
      endurance80Min: 15.3,
      endurance100Min: 19.2,
    },
    thrust: { toWeight: 1.935, maxTotalN: 96.76, maxPerRotorN: 24.19 },
    logs: { used: 39, flightSeconds: 4040, maxAltitudeM: 46, maxSpeedMs: 7.07 },
    dragK: 0.4102,
  },
  low: {
    key: 'low',
    label: '低性能款',
    massKg: 3.6,
    massRangeKg: [3.5, 3.7],
    diagonalM: 0.64,
    adjacentSpanM: 0.54,
    propDiameterM: 0.36,
    airframe: {
      layout: 'quad_x',
      armLengthM: 0.32,
      motorPoles: 14,
      escModel: 'Hobbywing XRotor 40A',
      motorModel: 'YUAN H X4120II',
      motorKv: 400,
    },
    avionics: {
      flightController: 'CUAV X25 EVO',
      powerModule: 'PMU 2 Lite',
      powerModuleContinuousA: 120,
      rcLink: '2.4G 遥控 + SBUS/CRSF',
      telemetryLink: '数传 / 4G',
    },
    battery: {
      cellsSeries: 6,
      capacityMah: 10000,
      energyWh: 222,
      packFullV: 25.2,
      packNominalV: 22.2,
      packEmptyV: 21.6,
      connector: 'XT90',
    },
    hover: {
      throttle: 0.4339,
      motorCommand: 0.4246,
      powerW: 515.1,
      voltageV: 22.62,
      currentA: 22.8,
      endurance80Min: 20.7,
      endurance100Min: 25.9,
    },
    thrust: { toWeight: 2.304, maxTotalN: 81.36, maxPerRotorN: 20.34 },
    logs: { used: 19, flightSeconds: 1830, maxAltitudeM: 68.8, maxSpeedMs: 5.56 },
    dragK: 0.4102,
  },
};

/** 6S 单体的告警与满电电压，仪表条与阈值共用 */
export const CELL_FULL_V = 4.2;
/** 3.67 V/cell：留出返航余量，低于此值页面进入预警 */
export const CELL_WARN_V = 3.67;
/** 6S 整包告警线 */
export const VOLTAGE_WARN_6S = 22.0;
/** 6S 整包满电 */
export const VOLTAGE_FULL_6S = 25.2;

/** 把整包电压换算成单体电压，便于和 3.6/4.2 V 的常识对照 */
export function cellVoltage(packVoltage: number, cells = 6): number {
  return packVoltage / cells;
}

/** 按剩余电压粗估电量百分比（线性近似，仅用于仪表条） */
export function packPercent(packVoltage: number, spec: RealVehicleSpec = REAL_VEHICLES.high): number {
  const { packEmptyV, packFullV } = spec.battery;
  const ratio = (packVoltage - packEmptyV) / (packFullV - packEmptyV);
  return Math.max(0, Math.min(1, ratio));
}
