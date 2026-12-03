/**
 * 实时建图页的二维栅格路径规划。
 * 把障碍物按安全距离膨胀后跑 A*，再对折线做视线简化，避免贴边飞行。
 */

export interface Obstacle {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
}

export interface Point2 {
  x: number;
  z: number;
}

export interface PlanOptions {
  /** 世界半边长，默认 ±12m */
  bounds?: number;
  /** 栅格边长（米） */
  cell?: number;
  /** 障碍物膨胀距离，给机体留出安全余量 */
  inflate?: number;
}

const DEFAULT_OPTIONS: Required<PlanOptions> = {
  bounds: 12,
  cell: 0.5,
  inflate: 0.35,
};

const inObstacle = (x: number, z: number, obstacles: Obstacle[], inflate: number): boolean =>
  obstacles.some(
    (item) =>
      Math.abs(x - item.x) <= item.width / 2 + inflate &&
      Math.abs(z - item.z) <= item.depth / 2 + inflate,
  );

const lineClear = (
  from: Point2,
  to: Point2,
  obstacles: Obstacle[],
  inflate: number,
): boolean => {
  const distance = Math.hypot(to.x - from.x, to.z - from.z);
  const steps = Math.max(1, Math.ceil(distance / 0.15));
  for (let index = 1; index < steps; index += 1) {
    const t = index / steps;
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    if (inObstacle(x, z, obstacles, inflate)) return false;
  }
  return true;
};

/** 视线简化：能直连就跳过中间栅格 */
const simplify = (points: Point2[], obstacles: Obstacle[], inflate: number): Point2[] => {
  if (points.length <= 2) return points;
  const result: Point2[] = [points[0]];
  let index = 0;
  while (index < points.length - 1) {
    let next = points.length - 1;
    while (next > index + 1 && !lineClear(points[index], points[next], obstacles, inflate)) {
      next -= 1;
    }
    result.push(points[next]);
    index = next;
  }
  return result;
};

/** 返回从起点到目标的航点（不含起点），无解时返回空数组 */
export function planPath(
  start: Point2,
  goal: Point2,
  obstacles: Obstacle[],
  options: PlanOptions = {},
): Point2[] {
  const { bounds, cell, inflate } = { ...DEFAULT_OPTIONS, ...options };
  const size = Math.round((bounds * 2) / cell) + 1;
  const toCell = (value: number): number =>
    Math.max(0, Math.min(size - 1, Math.round((value + bounds) / cell)));
  const toWorld = (cellValue: number): number => cellValue * cell - bounds;
  const indexOf = (cx: number, cz: number): number => cz * size + cx;
  const blocked = new Uint8Array(size * size);

  for (let cz = 0; cz < size; cz += 1) {
    for (let cx = 0; cx < size; cx += 1) {
      const x = toWorld(cx);
      const z = toWorld(cz);
      const onEdge = cx === 0 || cz === 0 || cx === size - 1 || cz === size - 1;
      blocked[indexOf(cx, cz)] = onEdge || inObstacle(x, z, obstacles, inflate) ? 1 : 0;
    }
  }

  const startCell = { cx: toCell(start.x), cz: toCell(start.z) };
  const goalCell = { cx: toCell(goal.x), cz: toCell(goal.z) };
  if (blocked[indexOf(startCell.cx, startCell.cz)]) {
    // 起点贴障碍时从附近找一格可通行点，避免直接判定无解
    const near = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].find(([dx, dz]) => !blocked[indexOf(startCell.cx + dx, startCell.cz + dz)]);
    if (!near) return [];
    startCell.cx += near[0];
    startCell.cz += near[1];
  }
  if (blocked[indexOf(goalCell.cx, goalCell.cz)]) return [];

  const startIndex = indexOf(startCell.cx, startCell.cz);
  const goalIndex = indexOf(goalCell.cx, goalCell.cz);
  const open = new Set<number>([startIndex]);
  const cameFrom = new Map<number, number>();
  const gScore = new Map<number, number>([[startIndex, 0]]);
  const heuristic = (cx: number, cz: number): number =>
    (Math.abs(cx - goalCell.cx) + Math.abs(cz - goalCell.cz)) * cell;
  const fScore = new Map<number, number>([[startIndex, heuristic(startCell.cx, startCell.cz)]]);

  const neighbors: [number, number, number][] = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  let guard = 0;
  while (open.size > 0 && guard < 40000) {
    guard += 1;
    let current = -1;
    let best = Infinity;
    open.forEach((index) => {
      const score = fScore.get(index) ?? Infinity;
      if (score < best) {
        best = score;
        current = index;
      }
    });
    if (current === goalIndex) break;
    open.delete(current);
    const cx = current % size;
    const cz = Math.floor(current / size);

    neighbors.forEach(([dx, dz, cost]) => {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) return;
      const nextIndex = indexOf(nx, nz);
      if (blocked[nextIndex]) return;
      // 禁止贴角斜穿，避免路径从两个障碍的缝隙里穿过去
      if (dx !== 0 && dz !== 0) {
        if (blocked[indexOf(cx + dx, cz)] || blocked[indexOf(cx, cz + dz)]) return;
      }
      const tentative = (gScore.get(current) ?? Infinity) + cost * cell;
      if (tentative < (gScore.get(nextIndex) ?? Infinity)) {
        cameFrom.set(nextIndex, current);
        gScore.set(nextIndex, tentative);
        fScore.set(nextIndex, tentative + heuristic(nx, nz));
        open.add(nextIndex);
      }
    });
  }

  if (!cameFrom.has(goalIndex) && goalIndex !== startIndex) return [];

  const cells: Point2[] = [];
  let cursor = goalIndex;
  while (cursor !== startIndex) {
    const cx = cursor % size;
    const cz = Math.floor(cursor / size);
    cells.push({ x: toWorld(cx), z: toWorld(cz) });
    const previous = cameFrom.get(cursor);
    if (previous === undefined) return [];
    cursor = previous;
  }
  cells.reverse();
  // 终点用真实点击位置；若末段会蹭到障碍则保留栅格中心
  if (cells.length > 0) {
    const previous = cells.length > 1 ? cells[cells.length - 2] : start;
    if (lineClear(previous, goal, obstacles, inflate)) {
      cells[cells.length - 1] = { x: goal.x, z: goal.z };
    }
  }
  // 把真实起点一起送进简化，避免留下紧贴起点的冗余栅格点
  return simplify([start, ...cells], obstacles, inflate).slice(1);
}
