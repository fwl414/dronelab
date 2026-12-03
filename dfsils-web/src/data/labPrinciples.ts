/**
 * 3D 实验室 · 原理页配置
 * 各页共用同一套「步骤讲解 + 参数滑条 + 可视化」骨架：
 * 桨叶升力、三相换相、PWM 调速、电池续航、姿态闭环、GPS 定位，
 * 以及图传链路、云台增稳、机架刚度三门结构 / 链路课。
 * 所有计算都是教学近似，面板中均标注了简化前提。
 */

import { MODEL } from './labSpecs';

export interface PrincipleStep {
  title: string;
  body: string;
}

export interface PrincipleSlider {
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  initial: number;
}

/** 课内子视图：切换子视图沿用当前参数，换课才回到该课默认值 */
export interface PrincipleView {
  id: string;
  label: string;
  /** 进入课程时默认停在哪个子视图；不标时取第一个 */
  default?: boolean;
}

/**
 * 3D 模型视图配置：每个子视图对应一个相机机位与主讲部件。
 * 坐标与 Lab 的 VIEWS 同一套世界坐标；part 用字符串，数据层不依赖三维组件。
 */
export interface PrincipleSceneView {
  camera: [number, number, number];
  target: [number, number, number];
  /** 主讲部件 id：进入课程时高亮并出聚焦环 */
  part: string;
  /** 3D 舞台角落的视角说明 */
  hint: string;
}

export interface PrincipleScene {
  /** 子视图 id → 机位；缺项时退回默认子视图 */
  views: Record<string, PrincipleSceneView>;
  /** 演示动画机位：打开 3D 演示动画时把镜头推到动画发生的位置 */
  anim?: PrincipleSceneView;
}

export interface Principle {
  id: string;
  title: string;
  subtitle: string;
  available: boolean;
  /** 所属系统：原理卡右上角的分类标签 */
  system: '动力系统' | '飞控系统' | '链路系统' | '机架结构';
  /** 课程短名，例如「升力」「调速」，显示在页头课号后面 */
  tab: string;
  /** 课内子视图：每门课 2–3 个，和需求里的双视图 / 三视图一一对应 */
  views: PrincipleView[];
  /** 3D 模型视图：进入课程或切子视图时把相机推到对应机位 */
  scene?: PrincipleScene;
  /** 结构子视图里剖面小图的标题 */
  modelCaption: string;
  /** 结构子视图里对着剖面图要看的三件事 */
  modelPoints: string[];
  steps: PrincipleStep[];
  slider?: PrincipleSlider;
}

/** 单桨升力系数：以 1045 桨 6000 rpm 约 1 kg 推力标定，量纲 kg / rpm² */
const LIFT_K = 2.78e-8;

/** 演示用整机质量：与整机参考质量共用同一份机型参数，仅用于「悬停需要多少转速」的对照 */
export const CRAFT_MASS_KG = MODEL.referenceMassKg;

/** 单桨升力（克） */
export function liftPerRotorGrams(rpm: number): number {
  return LIFT_K * rpm * rpm * 1000;
}

/** 四桨总升力（千克） */
export function totalLiftKg(rpm: number): number {
  return (liftPerRotorGrams(rpm) * 4) / 1000;
}

/** 悬停所需转速：四桨总升力等于整机重力 */
export function hoverRpm(massKg: number = CRAFT_MASS_KG): number {
  return Math.sqrt(massKg / (4 * LIFT_K));
}

/* ------------------------------ 电调 · PWM 调速 ------------------------------ */

/** 电池串数：与机型参数共用同一份 6S 口径 */
export const PACK_CELLS = MODEL.battery.cellCount;

/** 整包标称电压（V）：串数 × 单芯标称电压，用于把占空比换算成相电压 */
export const PACK_NOMINAL_V = Number((PACK_CELLS * MODEL.battery.nominalCellV).toFixed(1));

/** 满转对应的电转速上限，仅用于把占空比换算成转速刻度 */
export const MAX_MOTOR_RPM = 9000;

/** 占空比 → 平均相电压：开关电源的平均值就是占空比乘母线电压 */
export function averagePhaseVoltage(dutyPct: number): number {
  return (dutyPct / 100) * PACK_NOMINAL_V;
}

/** 占空比 → 近似转速：低油门有启动死区，这里按线性近似并在面板注明 */
export function rpmFromDuty(dutyPct: number): number {
  return (dutyPct / 100) * MAX_MOTOR_RPM;
}

/* ---------------------------- 电池 · 分电与续航 ---------------------------- */

export const PACK_CAPACITY_AH = MODEL.battery.capacityMah / 1000;
/** 单芯内阻（毫欧），整包压降按串联累加 */
export const CELL_IR_MOHM = 8;

/** 带载端电压：满电 4.2 V/芯 减去内阻压降 */
export function packVoltageUnderLoad(currentA: number): number {
  const packIr = (CELL_IR_MOHM * PACK_CELLS) / 1000;
  return 4.2 * PACK_CELLS - currentA * packIr;
}

/** 续航（分钟）：容量除以电流 */
export function enduranceMinutes(currentA: number): number {
  return currentA <= 0 ? 0 : (PACK_CAPACITY_AH / currentA) * 60;
}

/** 放电倍率：电流相对容量的倍数 */
export function cRating(currentA: number): number {
  return currentA / PACK_CAPACITY_AH;
}

/* ---------------------------- 飞控 · 姿态闭环 ---------------------------- */

/** 姿态课固定的比例增益：本课只演示「初始偏差被修回水平」，增益对照留给 PID 调参台 */
export const ATTITUDE_KP = 1;

/** 演示用一阶姿态响应：时间常数随比例增益变小，角度按指数收敛到目标 */
export function attitudeAngle(timeSec: number, kp: number, initialDeg = 10): number {
  const tau = 1 / (0.6 + kp * 1.4);
  return initialDeg * Math.exp(-timeSec / tau);
}

/** 进入 ±5% 误差带所需的调节时间（秒） */
export function settleTime(kp: number, threshold = 0.05): number {
  const tau = 1 / (0.6 + kp * 1.4);
  return -tau * Math.log(threshold);
}

/* ---------------------------- GPS · 定位与罗盘 ---------------------------- */

/** 固定的卫星分布：方位角、仰角与信噪比，按可见颗数依次点亮 */
export const SATELLITES: { azimuth: number; elevation: number; snr: number }[] = [
  { azimuth: 34, elevation: 62, snr: 44 },
  { azimuth: 128, elevation: 48, snr: 41 },
  { azimuth: 212, elevation: 71, snr: 39 },
  { azimuth: 296, elevation: 39, snr: 37 },
  { azimuth: 76, elevation: 24, snr: 34 },
  { azimuth: 168, elevation: 18, snr: 33 },
  { azimuth: 248, elevation: 27, snr: 31 },
  { azimuth: 332, elevation: 15, snr: 29 },
  { azimuth: 12, elevation: 36, snr: 27 },
  { azimuth: 96, elevation: 66, snr: 25 },
  { azimuth: 196, elevation: 52, snr: 23 },
  { azimuth: 284, elevation: 58, snr: 21 },
  { azimuth: 54, elevation: 12, snr: 18 },
  { azimuth: 142, elevation: 74, snr: 16 },
  { azimuth: 226, elevation: 33, snr: 14 },
  { azimuth: 318, elevation: 22, snr: 12 },
];

/** 定位解算质量：少于 4 颗无法三维定位，颗数越多几何精度越高 */
export function fixQuality(count: number): { label: string; hdop: number } {
  if (count < 4) return { label: '无法定位', hdop: 99 };
  const hdop = 5 / Math.sqrt(count - 3);
  if (count < 6) return { label: '2D 定位', hdop };
  if (count < 8) return { label: '3D 定位', hdop };
  return { label: '3D 定位 · 精度良好', hdop };
}

/* ------------------------ 升力 · 对照转速与读数口径 ------------------------ */

/** 升力课的三档对照转速：静止 / 常用悬停段 / 接近满油 */
export const LIFT_SAMPLE_RPMS = [0, 4200, 8400] as const;

/** 悬停时单桨需要承担的升力（克）：整机质量平均到四支桨 */
export function hoverGramsPerRotor(massKg: number = CRAFT_MASS_KG): number {
  return (massKg * 1000) / 4;
}

/* ---------------------- 换相 · 慢播（只改演示时间） ---------------------- */

/** 慢播每步间隔与步长：0.5 s 走 15° 电角度，只影响看的速度 */
export const COMMUTATION_SLOW_MS = 500;
export const COMMUTATION_SLOW_STEP = 15;

/* ------------------------ 电调 · 指令脉宽（µs） ------------------------ */

/** 标准 RC PWM 指令：周期 20 ms，脉宽 1000–2000 µs 对应 0–100% 油门 */
export const PWM_MIN_US = 1000;
export const PWM_MAX_US = 2000;
export const PWM_FRAME_HZ = 50;

/** 油门百分比 → 指令脉宽（µs）；它和功率级占空比不是同一个量 */
export function pulseWidthUs(dutyPct: number): number {
  return Math.round(PWM_MIN_US + (dutyPct / 100) * (PWM_MAX_US - PWM_MIN_US));
}

/* --------------------------- 电池 · 端电压告警 --------------------------- */

export type PackAlertLevel = 'normal' | 'notice' | 'alarm';

/** 端电压告警：低于 3.6 V/芯 注意，低于 3.4 V/芯 告警 */
export function packAlert(totalVoltage: number): {
  level: PackAlertLevel;
  label: string;
  detail: string;
} {
  const perCell = totalVoltage / PACK_CELLS;
  if (perCell < 3.4) {
    return {
      level: 'alarm',
      label: '低压告警',
      detail: `单芯 ${perCell.toFixed(2)} V，飞控会触发低压保护`,
    };
  }
  if (perCell < 3.6) {
    return {
      level: 'notice',
      label: '注意',
      detail: `单芯 ${perCell.toFixed(2)} V，该收油门准备返航`,
    };
  }
  return { level: 'normal', label: '正常', detail: `单芯 ${perCell.toFixed(2)} V，在安全区间` };
}

/* ------------------------ 飞控 · 误差、PID 与四路修正 ------------------------ */

export interface PidGains {
  kp: number;
  ki: number;
  kd: number;
}

export type PidPreset = 'P' | 'PD' | 'PID';

/**
 * 三档预设：P 只有比例；P+D 加阻尼；P+I+D 再消稳态偏差。
 * 增益是教学值，只用来比较三种组合，不是任何机型的调参结果。
 */
export const PID_PRESETS: Record<PidPreset, { label: string; gains: PidGains; note: string }> = {
  P: {
    label: 'P',
    gains: { kp: 1.2, ki: 0, kd: 0 },
    note: '只有比例：收敛慢，遇到持续扰动会留下稳态偏差',
  },
  PD: {
    label: 'P+D',
    gains: { kp: 2.4, ki: 0, kd: 0.6 },
    note: '加微分抑制过冲：收敛更快，残余偏差更小',
  },
  PID: {
    label: 'P+I+D',
    gains: { kp: 2.4, ki: 1.6, kd: 0.6 },
    note: '加积分消除稳态偏差：最终回到目标姿态',
  },
};

/** 演示用的持续扰动（度）：用来体现 P 与 PI 的差别 */
export const PID_DISTURBANCE_DEG = 1;

/** 初始滚转角上限，与滑条量程一致 */
export const ATTITUDE_MAX_DEG = 25;

/** 单路修正量上限（%）：超过就进入限幅，曲线与读数都标出来 */
export const MIX_LIMIT_PCT = 30;

/** 角度归一化到 [0, 360) */
export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** 姿态误差：目标减实际，折算到 (−180, 180]；负号表示要往回转 */
export function attitudeError(targetDeg: number, actualDeg: number): number {
  return (((targetDeg - actualDeg + 180) % 360) + 360) % 360 - 180;
}

/** 一阶响应的时间常数：增益越大越"紧"，但过大会被限幅与噪声限制 */
export function pidTau(gains: PidGains): number {
  return 1 / (0.6 + gains.kp * 0.55 + gains.kd * 0.9);
}

/** 稳态偏差：没有积分项时，持续扰动会被比例项放大成固定残差 */
export function pidSteadyOffset(gains: PidGains): number {
  return gains.ki > 0 ? 0 : PID_DISTURBANCE_DEG / gains.kp;
}

/** 某一时刻的姿态角：从初始偏差收敛到稳态值 */
export function pidAngleAt(timeSec: number, preset: PidPreset, initialDeg = 10): number {
  const gains = PID_PRESETS[preset].gains;
  const offset = pidSteadyOffset(gains);
  return offset + (initialDeg - offset) * Math.exp(-timeSec / pidTau(gains));
}

/**
 * 进入 ±5% 误差带的时间（秒）；稳态偏差本身就超出误差带时返回 null，
 * 面板据此显示「稳态偏差 x°」而不是给一个假的调节时间。
 */
export function pidSettleTime(preset: PidPreset, initialDeg = 10): number | null {
  if (initialDeg <= 0) return 0;
  const gains = PID_PRESETS[preset].gains;
  const offset = pidSteadyOffset(gains);
  const band = initialDeg * 0.05;
  const remaining = Math.abs(offset);
  if (remaining >= band) return null;
  const ratio = (band - remaining) / Math.abs(initialDeg - offset);
  if (ratio <= 0 || ratio >= 1) return null;
  return -pidTau(gains) * Math.log(ratio);
}

/**
 * 四路修正：误差为负时右侧两桨加速、左侧两桨减速，合力矩把机体往回转。
 * M1 右前、M2 左前、M3 左后、M4 右后，正值为加速。
 */
export function mixerCorrection(
  errorDeg: number,
  preset: PidPreset = 'PD',
): { m1: number; m2: number; m3: number; m4: number; saturated: boolean } {
  const raw = PID_PRESETS[preset].gains.kp * errorDeg * 0.6;
  const clamped = Math.max(-MIX_LIMIT_PCT, Math.min(MIX_LIMIT_PCT, raw));
  return {
    m1: -clamped,
    m2: clamped,
    m3: clamped,
    m4: -clamped,
    saturated: Math.abs(raw) > MIX_LIMIT_PCT,
  };
}

/* --------------------------- GPS · 罗盘与磁偏角 --------------------------- */

/** 北京附近的磁偏角：磁北相对真北偏西，真航向 = 磁航向 + 磁偏角 */
export const MAG_DECLINATION_DEG = -6.2;

/** 「干扰 +18°」开关：只改罗盘模拟读数，不动真北与地面航迹 */
export const COMPASS_INTERFERENCE_DEG = 18;

/** 有风时机头与地面航迹的夹角，用来演示两者不是同一个量 */
export const COMPASS_TRACK_OFFSET_DEG = 12;

/** 磁航向 → 真航向 */
export function trueHeading(magneticDeg: number, declinationDeg = MAG_DECLINATION_DEG): number {
  return normalizeDeg(magneticDeg + declinationDeg);
}

/** 罗盘读数：开了干扰就在模拟读数上叠 +18°，真航向与航迹不受影响 */
export function compassReading(magneticDeg: number, interference: boolean): number {
  return normalizeDeg(magneticDeg + (interference ? COMPASS_INTERFERENCE_DEG : 0));
}

/** 罗盘读数与真航向之差，正负表示偏在真北的哪一侧 */
export function compassError(trueDeg: number, readingDeg: number): number {
  return attitudeError(trueDeg, readingDeg);
}

/** 地面航迹：有风时机头与航迹不一致，这里按固定风偏演示 */
export function groundTrack(headingDeg: number, offsetDeg = COMPASS_TRACK_OFFSET_DEG): number {
  return normalizeDeg(headingDeg + offsetDeg);
}

/* --------------------------- 图传 · 链路预算 --------------------------- */

/** 图传频段：5.8 GHz 是数字图传最常用的免许可频段之一 */
export const LINK_FREQ_MHZ = 5800;
/** 发射功率 600 mW 折算成 dBm：10·lg(600) ≈ 27.8 dBm */
export const LINK_TX_DBM = 27.8;
/** 收发两侧天线增益：教学按两侧各 2 dBi 的短棒天线计 */
export const LINK_ANTENNA_DBI = 2;
/** 接收灵敏度：低于这个电平就解不出画面 */
export const LINK_RX_SENSITIVITY_DBM = -90;

/** 自由空间损耗（dB）：32.44 + 20lg(f/MHz) + 20lg(d/km) */
export function freeSpaceLossDb(distanceM: number): number {
  const dKm = Math.max(distanceM, 1) / 1000;
  return 32.44 + 20 * Math.log10(LINK_FREQ_MHZ) + 20 * Math.log10(dKm);
}

/** 接收电平（dBm）= 发射功率 + 收发天线增益 − 路径损耗 */
export function rxLevelDbm(distanceM: number): number {
  return LINK_TX_DBM + LINK_ANTENNA_DBI * 2 - freeSpaceLossDb(distanceM);
}

/** 链路余量（dB）= 接收电平 − 接收灵敏度；余量越大越耐遮挡 */
export function linkMarginDb(distanceM: number): number {
  return rxLevelDbm(distanceM) - LINK_RX_SENSITIVITY_DBM;
}

export type LinkLevel = 'good' | 'weak' | 'lost';

/** 余量判定：≥10 dB 稳定，≥3 dB 临界，再低就失联 */
export function linkQuality(distanceM: number): {
  level: LinkLevel;
  label: string;
  detail: string;
} {
  const margin = linkMarginDb(distanceM);
  if (margin < 3) {
    return {
      level: 'lost',
      label: '失联',
      detail: `余量 ${margin.toFixed(1)} dB，画面会先花屏再断开`,
    };
  }
  if (margin < 10) {
    return {
      level: 'weak',
      label: '临界',
      detail: `余量 ${margin.toFixed(1)} dB，遇到遮挡或转身就可能掉画面`,
    };
  }
  return {
    level: 'good',
    label: '稳定',
    detail: `余量 ${margin.toFixed(1)} dB，还留有余量抗遮挡`,
  };
}

/* ---------------------------- 云台 · 三轴增稳 ---------------------------- */

/** 云台俯仰行程：教学按 ±45° 的常见三轴云台计 */
export const GIMBAL_LIMIT_DEG = 45;
/** 增稳回路的跟随比例：1 才是完全抵消，实际控制总留一点残差 */
export const GIMBAL_FOLLOW_GAIN = 0.92;

/** 需要转过的补偿角：与机体姿态反向 */
export function gimbalCompensation(bodyDeg: number): number {
  return -bodyDeg;
}

/** 限幅后的云台实际输出角 */
export function gimbalApplied(bodyDeg: number): number {
  const raw = gimbalCompensation(bodyDeg) * GIMBAL_FOLLOW_GAIN;
  return Math.max(-GIMBAL_LIMIT_DEG, Math.min(GIMBAL_LIMIT_DEG, raw));
}

/** 画面残余倾斜：机体姿态加上云台实际输出，越接近 0 画面越稳 */
export function gimbalResidual(bodyDeg: number): number {
  return bodyDeg + gimbalApplied(bodyDeg);
}

/* ---------------------------- 机架 · 结构与刚度 ---------------------------- */

/** 单臂长度（mm）：650 mm 轴距的对角一半 */
export const ARM_LENGTH_MM = MODEL.wheelbaseMm / 2;

/** 悬臂梁一阶弯曲频率的标定系数：按 325 mm 机臂约 62 Hz 拟合，量纲 Hz·mm² */
const ARM_BENDING_K = 62 * ARM_LENGTH_MM * ARM_LENGTH_MM;

/** 机臂一阶弯曲频率（Hz）：臂越长越软，频率按长度平方下降 */
export function armBendingHz(armLengthMm: number): number {
  return ARM_BENDING_K / (armLengthMm * armLengthMm);
}

/** 桨叶通过频率（Hz）：转速 × 叶数 / 60，是激励机臂振动的主频 */
export function bladePassHz(rpm: number, blades = 2): number {
  return (rpm * blades) / 60;
}

/** 频率比：通过频率 / 一阶弯曲频率；接近 1 就是共振风险区 */
export function resonanceRatio(armLengthMm: number, rpm: number): number {
  return bladePassHz(rpm) / armBendingHz(armLengthMm);
}

export type Phase = 'A' | 'B' | 'C';

/** 六步换相：每一步给两相通电，第三相悬空，转子被磁场拉着走 60° */
export const COMMUTATION: { from: Phase; to: Phase }[] = [
  { from: 'A', to: 'B' },
  { from: 'A', to: 'C' },
  { from: 'B', to: 'C' },
  { from: 'B', to: 'A' },
  { from: 'C', to: 'A' },
  { from: 'C', to: 'B' },
];

/** 把 0–360° 电角度折算到第几步换相 */
export function commutationIndex(angle: number): number {
  const normalized = ((angle % 360) + 360) % 360;
  return Math.floor(normalized / 60);
}

/** 三相电流：通电相为 +1 / −1，悬空相为 0 */
export function phaseCurrents(angle: number): Record<Phase, number> {
  const step = COMMUTATION[commutationIndex(angle)];
  const currents: Record<Phase, number> = { A: 0, B: 0, C: 0 };
  currents[step.from] = 1;
  currents[step.to] = -1;
  return currents;
}

export const PRINCIPLES: Principle[] = [
  {
    id: 'lift',
    title: '桨叶 · 升力原理',
    subtitle: '升力与转速的平方成正比',
    available: true,
    system: '动力系统',
    tab: '升力',
    views: [
      { id: 'airfoil', label: '翼型' },
      { id: 'lift', label: '升力', default: true },
    ],
    scene: {
      views: {
        airfoil: {
          camera: [3.9, 0.55, 4.1],
          target: [1.78, 0.35, 1.78],
          part: 'prop_fr',
          hint: '前右桨 · 桨叶剖面 A-A',
        },
        lift: {
          camera: [4.8, 2.0, 4.9],
          target: [1.78, 0.4, 1.78],
          part: 'prop_fr',
          hint: '前右桨 · 桨盘与升力箭头',
        },
      },
      // 动画机位：压到桨盘侧下方，气流光点、上下洗箭头与升力箭头同框
      anim: {
        camera: [4.3, 1.4, 4.6],
        target: [1.78, 0.3, 1.78],
        part: 'prop_fr',
        hint: '前右桨 · 气流光点与升力演示',
      },
    },
    modelCaption: '桨叶剖面 A-A',
    modelPoints: [
      '前缘圆钝、后缘收尖，弦线与桨盘平面约成 13° 迎角。',
      '上表面气流快、静压低，下表面受压缩，压差合成为升力。',
      '剖面为教学示意，不代表某种具体翼型的实测压力分布。',
    ],
    slider: { label: '电机转速', min: 0, max: 9000, step: 100, unit: 'rpm', initial: 4200 },
    steps: [
      {
        title: '桨叶把空气往下推',
        body: '桨叶有迎角，旋转时像一束斜着切进空气的薄片，把前方的空气向下加速。被推走的空气带走动量，桨就获得一个向上的反作用力。',
      },
      {
        title: '升力来自动量变化',
        body: '单位时间被向下加速的空气质量越大、出口速度越高，升力就越大。这就是为什么加大桨径或提高转速都能增升，但两者的代价不同。',
      },
      {
        title: '升力随转速平方增长',
        body: '升力正比于转速的平方：转速翻倍，升力约变成四倍。所以起飞时推油门到最后一段会显得特别"猛"，而低油门区几乎没有余量。',
      },
      {
        title: '反扭矩要靠反桨抵消',
        body: '桨叶推空气的同时，空气也在反向推桨，机体因此产生绕竖轴的扭矩。四旋翼用两正两反的桨，让相邻电机的反扭矩互相抵消，靠转速差来转向。',
      },
    ],
  },
  {
    id: 'commutation',
    title: '电机 · 三相换相',
    subtitle: '六步换相把直流变成旋转磁场',
    available: true,
    system: '动力系统',
    tab: '换相',
    views: [
      { id: 'stator', label: '结构' },
      { id: 'phase', label: '换相', default: true },
    ],
    scene: {
      views: {
        stator: {
          camera: [3.9, 1.7, 4.2],
          target: [1.78, 0.17, 1.78],
          part: 'motor_01',
          hint: '前右电机 · 定子三相分布',
        },
        phase: {
          camera: [4.1, 1.5, 4.3],
          target: [1.78, 0.25, 1.78],
          part: 'motor_01',
          hint: '前右电机 · 六步换相',
        },
      },
      // 动画机位：贴近电机，六条电流光点在两相通电相之间来回可见
      anim: {
        camera: [3.6, 1.15, 3.7],
        target: [1.78, 0.2, 1.78],
        part: 'motor_01',
        hint: '前右电机 · 换相电流光点',
      },
    },
    modelCaption: '定子三相 · 相隔 120°',
    modelPoints: [
      '三组线圈在定子上各占 120°，任意时刻只有两相通电。',
      '通电两相形成一条穿过转子的磁力线，把永磁转子拉着走。',
      '转子每转过 60° 电角度，电调就换到下一组线圈。',
    ],
    slider: { label: '电角度', min: 0, max: 360, step: 5, unit: '°', initial: 30 },
    steps: [
      {
        title: '定子线圈分三相',
        body: '无刷电机的定子上绕有三组线圈，分别记为 A、B、C，空间上相隔 120°。给哪两相通电，磁场的方向就指向哪一边。',
      },
      {
        title: '一步只给两相通电',
        body: '六步换相每次只让两相通电，第三相悬空：一相进、一相出，电流形成一条穿过转子的磁力线，把永磁转子拉到与磁场对齐的位置。',
      },
      {
        title: '每 60° 换一次相',
        body: '转子快对齐时立刻换到下一组，磁场向前跳 60°，转子继续被拉着追。六步走完正好一圈电周期，转速由换相频率决定。',
      },
      {
        title: '反电动势告诉电调何时换',
        body: '转子转动会在悬空相上感应出反电动势，电调检测它过零的时刻来判断转子位置，从而在没有霍尔传感器的前提下完成换相。',
      },
    ],
  },
  {
    id: 'pwm',
    title: '电调 · PWM 调速',
    subtitle: '占空比决定平均电压',
    available: true,
    system: '动力系统',
    tab: '调速',
    views: [
      { id: 'signal', label: '信号' },
      { id: 'commutation', label: '换相' },
      { id: 'regulation', label: '调压', default: true },
    ],
    scene: {
      views: {
        signal: {
          camera: [1.4, -0.1, 3.6],
          target: [-0.03, -0.2, 0.5],
          part: 'esc_01',
          hint: '机腹电调 · 指令脉宽',
        },
        commutation: {
          camera: [2.6, 0.3, 3.9],
          target: [0, -0.25, 0.5],
          part: 'esc_01',
          hint: '机腹电调 · 六桥臂换相',
        },
        regulation: {
          camera: [1.9, 0.1, 3.7],
          target: [-0.03, -0.2, 0.5],
          part: 'esc_01',
          hint: '机腹电调 · 占空比与等效电压',
        },
      },
      // 动画机位：正对电调上的波形卡，扫描游标与方波同时看得清
      anim: {
        camera: [1.4, 0.6, 2.6],
        target: [-0.03, 0.1, 0.55],
        part: 'esc_01',
        hint: '机腹电调 · PWM 波形扫描',
      },
    },
    modelCaption: '半桥开关 · 一个周期',
    modelPoints: [
      '上下桥臂的 MOS 管交替导通，把直流母线斩成方波。',
      '导通时间占一个周期的比例就是占空比，平均电压随之变化。',
      '开关只工作在全开或全关，发热小，这是它比线性调速高效的原因。',
    ],
    slider: { label: '油门占空比', min: 0, max: 100, step: 1, unit: '%', initial: 50 },
    steps: [
      {
        title: '电调不是可变电阻',
        body: '电调内部的 MOS 管只有全开和全关两种状态，靠高速开关而不是靠"降压"来调速。全开时几乎不发热，这正是它比线性调速效率高的原因。',
      },
      {
        title: '占空比决定平均电压',
        body: '开关频率固定，导通时间占一个周期的比例就是占空比。相电压的平均值等于占空比乘以母线电压，占空比 50% 就相当于一半电压。',
      },
      {
        title: '平均电压决定转速',
        body: '相电压越高，绕组电流上升越快，电机出力越大。低油门段存在启动死区，所以起步会比线性关系略"迟钝"。',
      },
      {
        title: '开关频率要高于听觉范围',
        body: '电调通常工作在十几到几十千赫兹，超过人耳敏感区间，所以电机转起来是"嗡"而不是刺耳的啸叫。频率太低会听到明显抖动和噪音。',
      },
    ],
  },
  {
    id: 'power',
    title: '电池 · 分电与续航',
    subtitle: '容量、压降与放电倍率',
    available: true,
    system: '动力系统',
    tab: '供电',
    views: [
      { id: 'series', label: '串联' },
      { id: 'distribution', label: '分电' },
      { id: 'sag', label: '压降', default: true },
    ],
    scene: {
      views: {
        series: {
          camera: [2.0, -0.1, 3.8],
          target: [0, -0.45, 0.35],
          part: 'battery_01',
          hint: '机腹电池 · 6S 串联',
        },
        distribution: {
          camera: [2.6, -0.5, 3.4],
          target: [0, -0.5, 0.35],
          part: 'battery_01',
          hint: '机腹电池 · 主插头与平衡头',
        },
        sag: {
          camera: [1.6, 0.3, 4.0],
          target: [0, -0.3, 0.5],
          part: 'battery_01',
          hint: '机腹电池 · 带载端电压',
        },
      },
      // 动画机位：对准电池出线，电流光点沿主线流向插头的过程完整入画
      anim: {
        camera: [1.7, 0.35, 2.8],
        target: [0, -0.42, 0.63],
        part: 'battery_01',
        hint: '机腹电池 · 主电源电流',
      },
    },
    modelCaption: '6S 电芯串联 + XT90',
    modelPoints: [
      '6 颗电芯串联：电压相加，容量不变。',
      '每颗电芯都有内阻，大电流下压降逐颗叠加，端电压被拉低。',
      'XT90 承受整机电流，插拔前应先断开负载，避免打火。',
    ],
    slider: { label: '放电电流', min: 0, max: 120, step: 1, unit: 'A', initial: 30 },
    steps: [
      {
        title: '串联升压，不升容量',
        body: '6S 是 6 颗电芯串联，电压相加、容量不变。想要更长的续航要加容量（并联），想要更高的转速要加串数。',
      },
      {
        title: '放电倍率是安全边界',
        body: `${MODEL.battery.capacityMah} mAh、${MODEL.battery.cRate}C 意味着理论上可持续输出 ${Math.round((MODEL.battery.capacityMah * MODEL.battery.cRate) / 1000)} A。实际使用要留余量，长期贴着上限放电会加速电芯衰减。`,
      },
      {
        title: '内阻带来压降',
        body: '电流越大，电芯内阻上的压降越明显，端电压被拉低。这也是为什么满油门时图传容易花屏、飞控可能触发低压保护。',
      },
      {
        title: '续航与电流成反比',
        body: '续航时间等于容量除以平均电流。油门越大续航掉得越快，而且是近似反比关系——把电流翻倍，续航就砍半。',
      },
    ],
  },
  {
    id: 'attitude',
    title: '飞控 · 姿态闭环',
    subtitle: '感知、比较、修正',
    available: true,
    system: '飞控系统',
    tab: '姿态',
    views: [
      { id: 'sense', label: '感知' },
      { id: 'compare', label: '比较' },
      { id: 'correct', label: '修正', default: true },
    ],
    scene: {
      views: {
        sense: {
          camera: [3.6, 2.0, 3.8],
          target: [0.7, 0.5, 0.3],
          part: 'fc_01',
          hint: '飞控 · 目标与实际姿态',
        },
        compare: {
          camera: [4.2, 2.2, 4.2],
          target: [0.9, 0.6, 0.4],
          part: 'fc_01',
          hint: '飞控 · 四路差速修正',
        },
        correct: {
          camera: [4.6, 2.4, 4.6],
          target: [1.15, 0.9, 0.47],
          part: 'fc_01',
          hint: '飞控 · 姿态收敛曲线',
        },
      },
      // 动画机位：抬高俯视四个桨盘，差速脉冲环的上浮下沉一眼能比出来
      anim: {
        camera: [3.6, 3.6, 3.6],
        target: [0, 0.1, 0],
        part: 'fc_01',
        hint: '四桨 · 差速修正脉冲',
      },
    },
    modelCaption: '飞控板 · 传感器与三轴',
    modelPoints: [
      '陀螺仪测三轴角速度，加速度计测重力方向。',
      '两者融合出当前姿态，与目标姿态相减得到误差。',
      'PID 把误差换成四路电机差速，差速再产生修正力矩。',
    ],
    slider: { label: '初始滚转角', min: 0, max: 25, step: 1, unit: '°', initial: 10 },
    steps: [
      {
        title: '感知：知道自己歪了多少',
        body: '陀螺仪测三轴角速度，加速度计测重力方向，两者融合得到当前姿态。没有这一步，飞控无从判断机体是平还是斜。拖动滑条给出初始滚转角，就等于把机体先推歪再看它怎么回正。',
      },
      {
        title: '比较：目标与实际之差',
        body: '遥控给出的目标姿态与实际姿态相减，得到误差。误差的符号决定该往哪边修，大小决定修多少。目标水平、实际歪了 10°，误差就是 10°。',
      },
      {
        title: '修正：把误差变成电机差速',
        body: '比例项直接把误差乘以增益，转成四个电机的转速差：一侧加速、一侧减速，合力矩把机体推回水平。增益越大修得越快，但过大会引起振荡；积分项消除持续偏差，微分项抑制过冲。',
      },
    ],
  },
  {
    id: 'gnss',
    title: 'GPS · 定位与罗盘',
    subtitle: '卫星定位与磁航向',
    available: true,
    system: '飞控系统',
    tab: '定位',
    views: [
      { id: 'satellite', label: '卫星', default: true },
      { id: 'compass', label: '罗盘' },
    ],
    scene: {
      views: {
        satellite: {
          camera: [4.8, 3.4, 4.6],
          target: [0.4, 1.0, -0.3],
          part: 'gps_01',
          hint: 'GPS 天线 · 卫星几何',
        },
        compass: {
          camera: [2.4, 3.6, 2.2],
          target: [0.4, 0.55, -0.3],
          part: 'gps_01',
          hint: 'GPS 天线 · 罗盘俯视',
        },
      },
      // 动画机位：退到天线斜上方，卫星测距光点从卫星落到天线的整条路径都在画面里
      anim: {
        camera: [5.4, 3.6, 5.2],
        target: [0.4, 1.4, -0.3],
        part: 'gps_01',
        hint: 'GPS 天线 · 卫星测距光点',
      },
    },
    modelCaption: '圆盘天线 · 卫星几何',
    modelPoints: [
      '单天线 GPS 只能解出位置与地速方向，静止时给不出机头朝向。',
      '卫星分布越分散，精度因子 DOP 越小；扎堆时误差被放大。',
      '航向由磁罗盘提供，安装时要抬高并远离动力线。',
    ],
    slider: { label: '可见卫星', min: 0, max: 16, step: 1, unit: '颗', initial: 10 },
    steps: [
      {
        title: '测距靠时间差',
        body: '接收机通过信号传播时间算出到每颗卫星的距离，再用人造卫星的已知位置反推自身坐标。至少需要 4 颗才能同时解出经度、纬度和高度。',
      },
      {
        title: '几何分布决定精度',
        body: '卫星扎堆在同一片天空时，误差会被放大；分布越分散，精度因子 DOP 越小。所以同样的颗数，天空图越"开"越好。',
      },
      {
        title: '航向不能靠 GPS 单独给',
        body: '单天线 GPS 只能给出位置和地速方向，静止时无法确定机头朝向。航向要靠磁罗盘，或双天线定向。',
      },
      {
        title: '磁罗盘怕干扰',
        body: '磁罗盘测的是地磁方向，电源线、电机和金属结构都会干扰它。所以罗盘要装在高处远离动力线，并且需要做校准。',
      },
    ],
  },
  {
    id: 'link',
    title: '图传 · 链路预算',
    subtitle: '发射功率、路径损耗与接收余量',
    available: true,
    system: '链路系统',
    tab: '图传',
    views: [
      { id: 'budget', label: '链路', default: true },
      { id: 'antenna', label: '天线' },
    ],
    scene: {
      views: {
        budget: {
          camera: [2.6, 0.2, 1.4],
          target: [0.32, -0.5, -0.36],
          part: 'vtx_01',
          hint: '机尾图传 · 链路余量',
        },
        antenna: {
          camera: [1.9, -0.1, 2.4],
          target: [0.32, -0.55, -0.36],
          part: 'vtx_01',
          hint: '机尾图传 · 天线与极化',
        },
      },
      // 动画机位：从机尾斜后方看回传信号离开天线
      anim: {
        camera: [2.9, 0.5, 1.9],
        target: [0.32, -0.45, -0.36],
        part: 'vtx_01',
        hint: '机尾图传 · 回传信号',
      },
    },
    modelCaption: '5.8 GHz 图传模块',
    modelPoints: [
      '模块只有一块橡皮大小，鞭状天线从机腹向下伸出。',
      `发射功率 600 mW 折算约 ${LINK_TX_DBM} dBm，功率翻倍也只多 3 dB。`,
      '天线极化方向要和地面天线一致，歪 45° 就损失一半功率。',
    ],
    slider: { label: '传输距离', min: 10, max: 3000, step: 10, unit: 'm', initial: 500 },
    steps: [
      {
        title: '功率用 dBm 计',
        body: `发射功率 600 mW 就是 ${LINK_TX_DBM} dBm。用对数刻度是因为链路里每一段都在乘增益或除损耗，换成 dB 之后加减就够了：功率翻倍只加 3 dB，翻十倍才加 10 dB。`,
      },
      {
        title: '距离翻倍，损耗加 6 dB',
        body: '自由空间损耗随距离平方增长：距离翻一倍，损耗加 6 dB，相当于发射功率被砍掉四分之三。所以图传距离上不去时，先看天线和遮挡，而不是一味加功率。',
      },
      {
        title: '余量 = 接收电平 − 灵敏度',
        body: `接收电平 = 发射功率 + 收发天线增益 − 路径损耗。它减去接收灵敏度 ${LINK_RX_SENSITIVITY_DBM} dBm 就是链路余量：余量 10 dB 以上算稳，3 dB 上下就会先花屏。`,
      },
      {
        title: '天线与遮挡比功率更关键',
        body: '天线极化不一致、机身挡住天线、贴地飞行，都会额外吃掉十几 dB。把天线放到机身下方、让极化对齐，比把功率从 600 mW 加到 1 W 更有效。',
      },
    ],
  },
  {
    id: 'gimbal',
    title: '云台 · 三轴增稳',
    subtitle: '机体在动，画面不动',
    available: true,
    system: '飞控系统',
    tab: '云台',
    views: [
      { id: 'axis', label: '三轴' },
      { id: 'stabilize', label: '增稳', default: true },
    ],
    scene: {
      views: {
        axis: {
          camera: [2.8, -0.6, 3.0],
          target: [0, -0.9, 0.5],
          part: 'gimbal_01',
          hint: '机腹云台 · 三轴结构',
        },
        stabilize: {
          camera: [2.2, 0.2, 3.4],
          target: [0, -0.9, 0.5],
          part: 'gimbal_01',
          hint: '机腹云台 · 补偿角与残差',
        },
      },
      // 动画机位：压到云台侧下方，机体倾斜与云台反向转动同时入画
      anim: {
        camera: [3.2, -1.2, 2.4],
        target: [0, -0.95, 0.5],
        part: 'gimbal_01',
        hint: '机腹云台 · 反向补偿',
      },
    },
    modelCaption: '三轴云台 · 俯仰 / 横滚 / 航向',
    modelPoints: [
      '三个无刷电机分别负责航向、横滚与俯仰，相机吊在最内一圈。',
      'IMU 测出机体姿态，云台按反方向转过同样的角度。',
      `俯仰轴只有 ±${GIMBAL_LIMIT_DEG}° 行程，超出就顶到机械限位。`,
    ],
    slider: { label: '机体俯仰角', min: -25, max: 25, step: 1, unit: '°', initial: 12 },
    steps: [
      {
        title: '三轴各管一个方向',
        body: '航向轴抵消机头左右转，横滚轴抵消左右倾，俯仰轴抵消前后点头。三轴串起来，相机才能在空中保持指向不变。',
      },
      {
        title: '测出姿态才能反向抵消',
        body: '云台自己有 IMU，测的是相机的实际姿态而不是机体姿态。控制回路把相机姿态与目标姿态相减，误差直接送给三个轴的电机。',
      },
      {
        title: '补偿角与限位',
        body: `机体低头 12°，云台就要抬头 12°。俯仰行程只有 ±${GIMBAL_LIMIT_DEG}°，超过之后云台顶到限位，画面只能跟着机体一起转。`,
      },
      {
        title: '跟随增益留一点残差',
        body: `增稳回路不会 100% 抵消，本课按 ${GIMBAL_FOLLOW_GAIN} 的跟随比例演示，所以画面还会剩下零点几度的倾斜。增益调到 1 理论最稳，但实际会被噪声与延迟限制。`,
      },
    ],
  },
  {
    id: 'frame',
    title: '机架 · 结构与刚度',
    subtitle: '臂越长越软，共振要避开',
    available: true,
    system: '机架结构',
    tab: '机架',
    views: [
      { id: 'structure', label: '结构' },
      { id: 'stiffness', label: '刚度', default: true },
    ],
    scene: {
      views: {
        structure: {
          camera: [4.2, 2.4, 4.6],
          target: [-0.5, -0.1, 0.07],
          part: 'frame_01',
          hint: '机架 · 碳板与碳管',
        },
        stiffness: {
          camera: [5.2, 1.6, 5.4],
          target: [-0.5, 0, 0.07],
          part: 'frame_01',
          hint: '机架 · 一阶弯曲与轴距',
        },
      },
      // 动画机位：退到斜上方，四条机臂的弯曲方向同时看得见
      anim: {
        camera: [3.4, 3.0, 3.6],
        target: [-0.5, -0.05, 0.07],
        part: 'frame_01',
        hint: '机架 · 机臂弯曲演示',
      },
    },
    modelCaption: '碳板 + 碳管机臂',
    modelPoints: [
      '上下两块 2.0 mm 碳板夹住四根 φ25 mm 碳管机臂。',
      '管夹把机臂夹在板间，臂长决定整机轴距。',
      '机臂越短越硬：一阶弯曲频率按长度平方上升。',
    ],
    slider: { label: '机臂长度', min: 240, max: 360, step: 5, unit: 'mm', initial: ARM_LENGTH_MM },
    steps: [
      {
        title: '载荷从桨传到中心板',
        body: '升力先作用在电机座，再经机臂传到上下中心板，最后由中心板把四份力合成一份。机架要做的就是把这条路径上的变形压到最小。',
      },
      {
        title: '臂长决定轴距',
        body: `对角两只电机的距离就是轴距，等于单臂长度的两倍。本机 ${MODEL.wheelbaseMm} mm 轴距对应 ${ARM_LENGTH_MM} mm 机臂。臂越长，桨盘越不容易互相干扰，但整机也越软。`,
      },
      {
        title: '刚度随臂长快速下降',
        body: '把机臂当成一端固定的悬臂梁，一阶弯曲频率与长度的平方成反比：臂长增加 20%，频率掉到原来的七成左右，整机更容易被电机激励起来。',
      },
      {
        title: '避开共振区',
        body: '桨叶通过频率等于转速乘叶数再除以 60。它与机臂一阶弯曲频率接近时，画面会出现高频果冻，飞控的振动滤波也会被拖垮。设计要求两者至少错开 15%。',
      },
    ],
  },
];

/** 课程默认子视图 id：进入课程时用它取默认 3D 机位 */
export function defaultPrincipleViewId(principle: Principle): string | null {
  return principle.views.find((view) => view.default)?.id ?? principle.views[0]?.id ?? null;
}

/** 取某个子视图的 3D 机位；找不到对应配置时退回默认子视图 */
export function principleSceneAt(
  principle: Principle,
  viewId: string | null,
): PrincipleSceneView | null {
  if (!principle.scene) return null;
  const fallback = defaultPrincipleViewId(principle);
  return (
    (viewId ? principle.scene.views[viewId] : undefined) ??
    (fallback ? principle.scene.views[fallback] : undefined) ??
    Object.values(principle.scene.views)[0] ??
    null
  );
}

/** 取演示动画机位：没配动画机位的课退回当前子视图机位 */
export function principleAnimScene(
  principle: Principle,
  viewId: string | null,
): PrincipleSceneView | null {
  return principle.scene?.anim ?? principleSceneAt(principle, viewId);
}
