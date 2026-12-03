/**
 * 真机飞行回放数据。
 *
 * 数据来自 F:\jianmo\runs\twin_log_10_2026-8-6-10-23-32_20261106-221639.jsonl，
 * 是 shadow twin 按真机 ulog 重放出来的位姿序列：
 * - p 为 NED 位置（米），d 向下，所以高度 = -p[2]；
 * - q 为机体 FRD → NED 的四元数，顺序 [w, x, y, z]；
 * - m 为四路归一化油门 0..1。
 *
 * 前端只负责按时间轴取帧、换算姿态，不再二次伪造数据。
 */

import {
  REAL_VEHICLES,
  VOLTAGE_WARN_6S,
  type RealVehicleSpec,
} from '../data/realVehicle';

export interface TwinFrame {
  /** 相对日志开始的秒数 */
  t: number;
  /** NED 位置 [north, east, down]，米 */
  p: [number, number, number];
  /** 四元数 [w, x, y, z] */
  q: [number, number, number, number];
  /** 四路油门 0..1 */
  m: [number, number, number, number];
}

export interface TwinReplay {
  schema: string;
  /** 原始日志文件名，用于页面标注数据出处 */
  source: string;
  vehicle: 'high' | 'low';
  durationS: number;
  maxAltitudeM: number;
  maxSpeedMs: number;
  frames: TwinFrame[];
}

export const REPLAY_URL = '/replay/twin_log10.json';

/** 加载回放数据；失败时抛出，由调用方降级为不显示回放 */
export async function loadTwinReplay(url = REPLAY_URL): Promise<TwinReplay> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`回放数据加载失败：${response.status}`);
  const data = (await response.json()) as TwinReplay;
  if (!Array.isArray(data.frames) || data.frames.length < 2) {
    throw new Error('回放数据为空');
  }
  return data;
}

/** 二分查找当前时刻对应的帧下标（日志时间戳近似等间隔，但按时间取更稳） */
export function frameIndexAt(replay: TwinReplay, timeS: number): number {
  const frames = replay.frames;
  const clamped = Math.max(0, Math.min(replay.durationS, timeS));
  if (clamped >= frames[frames.length - 1].t) return frames.length - 1;
  let low = 0;
  let high = frames.length - 1;
  while (low < high - 1) {
    const mid = (low + high) >> 1;
    if (frames[mid].t <= clamped) low = mid;
    else high = mid;
  }
  return low;
}

/** 第 index 帧的水平速度与垂直速度（m/s），按相邻帧差分 */
export function speedAt(replay: TwinReplay, index: number): { horizontal: number; vertical: number } {
  const frames = replay.frames;
  const next = frames[Math.min(index + 1, frames.length - 1)];
  const prev = frames[Math.max(index - 1, 0)];
  const dt = Math.max(0.001, next.t - prev.t);
  const dn = next.p[0] - prev.p[0];
  const de = next.p[1] - prev.p[1];
  const dd = next.p[2] - prev.p[2];
  return {
    horizontal: Math.hypot(dn, de) / dt,
    vertical: -dd / dt,
  };
}

/** 当前帧高度（米，向上为正） */
export function altitudeOf(frame: TwinFrame): number {
  return -frame.p[2];
}

export interface AttitudeDeg {
  roll: number;
  pitch: number;
  yaw: number;
}

/**
 * 四元数 → 姿态角（度），ZYX 欧拉角。
 * 只用于 HUD 显示，3D 姿态直接用四元数换算，不经过欧拉角。
 */
export function attitudeDeg([w, x, y, z]: TwinFrame['q']): AttitudeDeg {
  const rad2deg = 180 / Math.PI;
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
  const sinPitch = Math.max(-1, Math.min(1, 2 * (w * y - z * x)));
  const pitch = Math.asin(sinPitch);
  const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  return { roll: roll * rad2deg, pitch: pitch * rad2deg, yaw: yaw * rad2deg };
}

/**
 * 把 NED 四元数换到 three.js 场景坐标。
 *
 * 场景约定：X 朝北、Y 朝天、Z 朝东，模型机头为 +X。
 * 机体轴 FRD 在 NED 里的分量拼成旋转矩阵的列，再逐轴换到场景坐标即可，
 * 这样不依赖具体的欧拉角顺序，横滚/俯仰/偏航都不会串轴。
 */
export function quaternionForScene([w, x, y, z]: TwinFrame['q']): [number, number, number, number] {
  // 旋转矩阵（机体 FRD → NED）
  const r00 = 1 - 2 * (y * y + z * z);
  const r01 = 2 * (x * y - w * z);
  const r02 = 2 * (x * z + w * y);
  const r10 = 2 * (x * y + w * z);
  const r11 = 1 - 2 * (x * x + z * z);
  const r12 = 2 * (y * z - w * x);
  const r20 = 2 * (x * z - w * y);
  const r21 = 2 * (y * z + w * x);
  const r22 = 1 - 2 * (x * x + y * y);

  // 机体三轴在 NED 中的方向：前、右、下
  const forward: [number, number, number] = [r00, r10, r20];
  const right: [number, number, number] = [r01, r11, r21];
  const down: [number, number, number] = [r02, r12, r22];

  // NED → 场景：north→X, east→Z, up→Y（即 down 取负）
  const toScene = (v: [number, number, number]): [number, number, number] => [
    v[0],
    -v[2],
    v[1],
  ];
  const f = toScene(forward);
  const u = toScene([-down[0], -down[1], -down[2]]);
  const r = toScene(right);

  // 模型 +X = 机头，+Y = 机背，+Z = 右翼
  const m00 = f[0], m01 = u[0], m02 = r[0];
  const m10 = f[1], m11 = u[1], m12 = r[1];
  const m20 = f[2], m21 = u[2], m22 = r[2];

  // 旋转矩阵 → 四元数（three.js 的 setFromRotationMatrix 等价算法）
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

/* ----------------------- 四路油门反推电流 / 电压 ----------------------- */

/** 6S 10Ah 整包内阻约 30 mΩ，大油门时电压随电流明显下沉 */
const PACK_RESISTANCE_OHM = 0.03;

export interface TwinPowerPoint {
  t: number;
  /** 四路油门均值 0..1 */
  throttle: number;
  /** 四路合计电功率（W） */
  powerW: number;
  /** 整包电流（A） */
  currentA: number;
  /** 整包端电压（V） */
  voltageV: number;
}

export interface TwinPowerEstimate {
  points: TwinPowerPoint[];
  peakCurrentA: number;
  /** 本次日志累计放电量（Ah） */
  usedAh: number;
  startV: number;
  endV: number;
}

/**
 * 用日志里的四路油门反推电流与电压，用于回放中的能耗曲线。
 *
 * - 单桨功率按 PX4 线性推力模型缩放：P = P_hover/4 · (油门 / 悬停油门)^1.5；
 * - 四路功率求和得到总功率，I = P / V；
 * - 6S 10Ah 电池按库仑积分算开路电压（25.2 → 21.6 V），再减去内阻压降。
 *
 * 结果是「按悬停标定反推的估算」，不是日志里的实测电压，页面上会标注。
 */
export function estimateTwinPower(
  replay: TwinReplay,
  spec: RealVehicleSpec = REAL_VEHICLES[replay.vehicle],
): TwinPowerEstimate {
  return estimatePowerFromFrames(replay.frames, spec);
}

/** 同一套能耗模型，实时孪生只有帧数组，直接复用 */
export function estimatePowerFromFrames(
  frames: TwinFrame[],
  spec: RealVehicleSpec,
): TwinPowerEstimate {
  const { hover, battery } = spec;
  const hoverCommand = Math.max(0.05, hover.motorCommand);
  const perMotorHoverW = hover.powerW / 4;
  const capacityAh = Math.max(0.001, battery.capacityMah / 1000);

  const points: TwinPowerPoint[] = [];
  let usedAh = 0;
  let peakCurrentA = 0;
  // 第一帧按满电起算，后续用上一帧端电压估算电流
  let voltage = battery.packFullV;

  frames.forEach((frame, index) => {
    const powerW = frame.m.reduce(
      (sum, command) =>
        sum + perMotorHoverW * Math.pow(Math.max(0, command) / hoverCommand, 1.5),
      0,
    );
    const openCircuitV =
      battery.packFullV - (battery.packFullV - battery.packEmptyV) * (usedAh / capacityAh);
    const currentA = powerW / Math.max(1, voltage);
    voltage = Math.max(battery.packEmptyV, openCircuitV - currentA * PACK_RESISTANCE_OHM);
    peakCurrentA = Math.max(peakCurrentA, currentA);

    const throttle = frame.m.reduce((sum, command) => sum + command, 0) / 4;
    points.push({ t: frame.t, throttle, powerW, currentA, voltageV: voltage });

    if (index > 0) {
      const dt = Math.max(0, frame.t - frames[index - 1].t);
      usedAh += (currentA * dt) / 3600;
    }
  });

  return {
    points,
    peakCurrentA,
    usedAh,
    startV: points[0]?.voltageV ?? battery.packFullV,
    endV: voltage,
  };
}

/* --------------------------- 飞行复盘与告警 --------------------------- */

export type TwinAlertCode = 'saturation' | 'attitude' | 'descent' | 'voltage';

export interface TwinFlightAlert {
  t: number;
  index: number;
  level: 'warn' | 'danger';
  code: TwinAlertCode;
  title: string;
  detail: string;
}

export interface TwinFlightSummary {
  frames: number;
  durationS: number;
  maxAltitudeM: number;
  maxSpeedMs: number;
  /** 四路油门均值的时间平均 */
  avgThrottle: number;
  /** 油门落在悬停点 ±3% 的时间占比 */
  hoverRatio: number;
  /** 任一桨超过 95% 的累计时长 */
  saturationS: number;
  maxTiltDeg: number;
  /** 倾斜超过 35° 的累计时长 */
  attitudeBreachS: number;
  usedAh: number;
  peakCurrentA: number;
  minVoltageV: number;
  alerts: TwinFlightAlert[];
}

const SATURATION_CMD = 0.95;
const TILT_WARN_DEG = 20;
const TILT_DANGER_DEG = 35;
const DESCENT_WARN_MS = 1.8;
const DESCENT_DANGER_MS = 2.8;

/**
 * 从一份真机日志生成复盘摘要与告警时间轴。
 *
 * 只依赖日志里的位置、姿态与四路油门：
 * - 电机饱和：任一桨 > 95%；
 * - 姿态超限：倾斜角 > 20° 预警、> 35° 危险；
 * - 下降过快：垂直速度 > 1.8 m/s 预警、> 2.8 m/s 危险；
 * - 电压偏低：反推端电压跌破 22.0 V（估算，仅供提示）。
 *
 * 同一类告警在连续越界期间只记一次，回落后重新布防。
 */
export function analyzeTwinFlight(
  replay: TwinReplay,
  spec: RealVehicleSpec = REAL_VEHICLES[replay.vehicle],
): TwinFlightSummary {
  const frames = replay.frames;
  const power = estimatePowerFromFrames(frames, spec);
  const hoverCommand = Math.max(0.05, spec.hover.motorCommand);

  const alerts: TwinFlightAlert[] = [];
  const armed = { saturation: true, attitude: true, descent: true };
  let maxAltitudeM = 0;
  let maxSpeedMs = 0;
  let maxTiltDeg = 0;
  let throttleSum = 0;
  let hoverFrames = 0;
  let saturationS = 0;
  let attitudeBreachS = 0;

  frames.forEach((frame, index) => {
    const altitude = -frame.p[2];
    maxAltitudeM = Math.max(maxAltitudeM, altitude);
    maxSpeedMs = Math.max(maxSpeedMs, speedAt(replay, index).horizontal);

    const throttle = frame.m.reduce((sum, command) => sum + command, 0) / 4;
    throttleSum += throttle;
    if (Math.abs(throttle - hoverCommand) <= 0.03) hoverFrames += 1;

    const attitude = attitudeDeg(frame.q);
    const tilt = Math.hypot(attitude.roll, attitude.pitch);
    maxTiltDeg = Math.max(maxTiltDeg, tilt);

    const dt = index > 0 ? Math.max(0, frame.t - frames[index - 1].t) : 0;
    if (frame.m.some((command) => command > SATURATION_CMD)) saturationS += dt;
    if (tilt > TILT_DANGER_DEG) attitudeBreachS += dt;

    const saturated = frame.m.some((command) => command > SATURATION_CMD);
    if (saturated && armed.saturation) {
      const peak = Math.max(...frame.m);
      alerts.push({
        t: frame.t,
        index,
        level: 'danger',
        code: 'saturation',
        title: '电机饱和',
        detail: `M${frame.m.indexOf(peak) + 1} ${(peak * 100).toFixed(0)}%`,
      });
      armed.saturation = false;
    } else if (!saturated) {
      armed.saturation = true;
    }

    if (tilt > TILT_WARN_DEG && armed.attitude) {
      alerts.push({
        t: frame.t,
        index,
        level: tilt > TILT_DANGER_DEG ? 'danger' : 'warn',
        code: 'attitude',
        title: '姿态超限',
        detail: `倾斜 ${tilt.toFixed(0)}°`,
      });
      armed.attitude = false;
    } else if (tilt <= TILT_WARN_DEG - 3) {
      armed.attitude = true;
    }

    // NED 下 p[2] 向下为正：数值变大说明正在掉高度
    const descent =
      dt > 0 && index > 0 ? (frame.p[2] - frames[index - 1].p[2]) / dt : 0;
    if (descent > DESCENT_WARN_MS && armed.descent) {
      alerts.push({
        t: frame.t,
        index,
        level: descent > DESCENT_DANGER_MS ? 'danger' : 'warn',
        code: 'descent',
        title: '下降过快',
        detail: `${descent.toFixed(1)} m/s`,
      });
      armed.descent = false;
    } else if (descent < 0.6) {
      armed.descent = true;
    }
  });

  const lowIndex = power.points.findIndex((point) => point.voltageV < VOLTAGE_WARN_6S);
  if (lowIndex >= 0) {
    alerts.push({
      t: power.points[lowIndex].t,
      index: lowIndex,
      level: 'warn',
      code: 'voltage',
      title: '电压偏低',
      detail: `${power.points[lowIndex].voltageV.toFixed(1)} V`,
    });
  }

  alerts.sort((a, b) => a.t - b.t);

  return {
    frames: frames.length,
    durationS: Math.max(0.001, replay.durationS),
    maxAltitudeM,
    maxSpeedMs,
    avgThrottle: frames.length ? throttleSum / frames.length : 0,
    hoverRatio: frames.length ? hoverFrames / frames.length : 0,
    saturationS,
    maxTiltDeg,
    attitudeBreachS,
    usedAh: power.usedAh,
    peakCurrentA: power.peakCurrentA,
    minVoltageV: power.points.length
      ? Math.min(...power.points.map((point) => point.voltageV))
      : spec.battery.packFullV,
    alerts,
  };
}
