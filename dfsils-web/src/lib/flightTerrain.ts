/**
 * 三维地形与航线复原。
 *
 * 没有外部高程数据，地形用几组正弦叠加出低模丘陵，只作为航线的空间参照；
 * 航线本身完全来自日志的 N/E 位置，按飞行包络等比缩放后铺在地形上方。
 */

import type { TwinFrame } from './twinReplay';

/** 地形边长（场景单位），航线被缩放到这个范围内 */
export const TERRAIN_SIZE = 24;
/** 航线在横向铺开的半径 */
export const ROUTE_RADIUS = 10.5;

export type Point3 = [number, number, number];

export interface TerrainRoute {
  /** 航线采样点，y 为叠加在地形之上的高度 */
  points: Point3[];
  /** 与 points 一一对应的速度着色（0..1 线性 RGB） */
  colors: Point3[];
  start: Point3;
  end: Point3;
  /** 原始日志里的最大水平速度，面板上展示 */
  maxSpeedMs: number;
}

/** 程序化地形高度：低频丘陵 + 一条斜向山脊，保证任何机位都看得见起伏 */
export function terrainHeightAt(x: number, z: number): number {
  return (
    Math.sin(x * 0.34) * Math.cos(z * 0.41) * 0.46 +
    Math.sin((x + z) * 0.17) * 0.55 +
    Math.cos(x * 0.09 - z * 0.13) * 0.32 -
    0.62
  );
}

/** 速度着色：慢段青、中段琥珀、快段红，与 3D 航迹一致 */
function routeColor(ratio: number): Point3 {
  const t = Math.max(0, Math.min(1, ratio));
  const cold: Point3 = [0.02, 0.71, 0.83];
  const warm: Point3 = [0.96, 0.62, 0.04];
  const hot: Point3 = [0.94, 0.27, 0.27];
  const mix = (a: Point3, b: Point3, k: number): Point3 => [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
  return t < 0.6 ? mix(cold, warm, t / 0.6) : mix(warm, hot, (t - 0.6) / 0.4);
}

/** 从日志帧生成地形上方的航线；帧数不足时返回 null */
export function buildTerrainRoute(frames: TwinFrame[]): TerrainRoute | null {
  if (frames.length < 2) return null;

  // 抽稀到约 220 点，长日志也能轻量渲染
  const step = Math.max(1, Math.ceil(frames.length / 220));
  const picked: TwinFrame[] = [];
  for (let index = 0; index < frames.length; index += step) picked.push(frames[index]);
  if (picked[picked.length - 1] !== frames[frames.length - 1]) {
    picked.push(frames[frames.length - 1]);
  }

  let minN = Infinity;
  let maxN = -Infinity;
  let minE = Infinity;
  let maxE = -Infinity;
  let minAlt = Infinity;
  let maxAlt = -Infinity;
  picked.forEach((frame) => {
    minN = Math.min(minN, frame.p[0]);
    maxN = Math.max(maxN, frame.p[0]);
    minE = Math.min(minE, frame.p[1]);
    maxE = Math.max(maxE, frame.p[1]);
    minAlt = Math.min(minAlt, -frame.p[2]);
    maxAlt = Math.max(maxAlt, -frame.p[2]);
  });

  const centerN = (minN + maxN) / 2;
  const centerE = (minE + maxE) / 2;
  const span = Math.max(6, maxN - minN, maxE - minE);
  const scale = (ROUTE_RADIUS * 2) / span;
  const altSpan = Math.max(2, maxAlt - minAlt);

  // 先算每个点的水平速度，用来着色
  const speeds = picked.map((_, index) => {
    const before = picked[Math.max(0, index - 1)];
    const after = picked[Math.min(picked.length - 1, index + 1)];
    const dt = Math.max(0.001, after.t - before.t);
    return Math.hypot(after.p[0] - before.p[0], after.p[1] - before.p[1]) / dt;
  });
  const maxSpeed = Math.max(0.5, ...speeds);

  const points: Point3[] = picked.map((frame) => {
    const x = (frame.p[0] - centerN) * scale;
    const z = (frame.p[1] - centerE) * scale;
    // 高度只做相对参考：越高越贴近航线顶端，但始终高于地形
    const ratio = (-frame.p[2] - minAlt) / altSpan;
    return [x, 2.35 + ratio * 1.55, z];
  });
  const colors = speeds.map((speed) => routeColor(speed / maxSpeed));

  return {
    points,
    colors,
    start: points[0],
    end: points[points.length - 1],
    maxSpeedMs: Math.max(...speeds),
  };
}
