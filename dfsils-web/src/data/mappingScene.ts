/**
 * 实时建图演示场景：设备间、货架、立柱等障碍物，
 * 以及用于生成激光点云的表面采样与三种机型预设。
 */

import type { Obstacle, Point2 } from '../lib/mappingPlanner';

export interface SceneObstacle extends Obstacle {
  id: string;
  label: string;
}

export const MAPPING_OBSTACLES: SceneObstacle[] = [
  { id: 'hall_a', label: '设备间 A', x: -6, z: -5, width: 4, depth: 3, height: 2.6 },
  { id: 'hall_b', label: '设备间 B', x: 4, z: -6, width: 3, depth: 3, height: 2.2 },
  { id: 'shelf', label: '备件货架', x: 6.5, z: 3, width: 2.5, depth: 5, height: 3 },
  { id: 'pillar', label: '承重柱', x: 0, z: 0, width: 1.2, depth: 1.2, height: 3.2 },
  { id: 'wall', label: '隔断墙', x: -7, z: 5, width: 5, depth: 1, height: 2.4 },
  { id: 'crate', label: '周转箱', x: 2, z: 7, width: 2, depth: 2, height: 1.4 },
];

export const MAPPING_WORLD_SIZE = 24;
export const MAPPING_START: Point2 = { x: -8, z: -8 };

export const MAPPING_TARGETS: { label: string; point: Point2 }[] = [
  { label: '东侧货架', point: { x: 8.5, z: 8 } },
  { label: '西侧隔断墙', point: { x: -8, z: 7.5 } },
  { label: '南侧入口', point: { x: 8, z: -8.5 } },
  { label: '北侧通道', point: { x: 0, z: 9.5 } },
];

export interface MappingRobot {
  id: string;
  name: string;
  description: string;
  /** 最大巡航速度，m/s */
  speed: number;
  /** 激光雷达有效半径，m */
  lidarRange: number;
  /** 3D 模型缩放 */
  scale: number;
  color: string;
}

export const MAPPING_ROBOTS: MappingRobot[] = [
  {
    id: 'fpv5',
    name: '5 寸穿越机',
    description: '速度快、雷达量程短，适合穿门与快速扫图',
    speed: 3.4,
    lidarRange: 4.2,
    scale: 0.46,
    color: '#f472b6',
  },
  {
    id: 'f450',
    name: '教学四旋翼 F450',
    description: '课堂标准机，速度与建图范围均衡',
    speed: 1.8,
    lidarRange: 5.5,
    scale: 0.56,
    color: '#38bdf8',
  },
  {
    id: 'inspection',
    name: '巡检四旋翼 650',
    description: '航时优先，适合设备间精细建图',
    speed: 1.2,
    lidarRange: 6.5,
    scale: 0.64,
    color: '#fbbf24',
  },
];

export interface CloudPoint {
  x: number;
  y: number;
  z: number;
}

/** 固定种子，保证每次进入页面的点云一致，便于对比建图进度 */
const mulberry32 = (seed: number) => () => {
  let value = (seed += 0x6d2b79f5);
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};

/** 在障碍物表面与地面上采样点，作为激光点云的候选点 */
export function samplePointCloud(): CloudPoint[] {
  const random = mulberry32(20261117);
  const points: CloudPoint[] = [];
  const jitter = (scale = 0.06): number => (random() - 0.5) * scale;

  MAPPING_OBSTACLES.forEach((obstacle) => {
    const halfWidth = obstacle.width / 2;
    const halfDepth = obstacle.depth / 2;
    const step = 0.3;
    // 四个侧面
    for (let x = -halfWidth; x <= halfWidth; x += step) {
      for (let y = 0.1; y <= obstacle.height; y += step) {
        points.push({
          x: obstacle.x + x + jitter(),
          y,
          z: obstacle.z - halfDepth + jitter(0.03),
        });
        points.push({
          x: obstacle.x + x + jitter(),
          y,
          z: obstacle.z + halfDepth + jitter(0.03),
        });
      }
    }
    for (let z = -halfDepth; z <= halfDepth; z += step) {
      for (let y = 0.1; y <= obstacle.height; y += step) {
        points.push({
          x: obstacle.x - halfWidth + jitter(0.03),
          y,
          z: obstacle.z + z + jitter(),
        });
        points.push({
          x: obstacle.x + halfWidth + jitter(0.03),
          y,
          z: obstacle.z + z + jitter(),
        });
      }
    }
    // 顶面
    for (let x = -halfWidth; x <= halfWidth; x += step) {
      for (let z = -halfDepth; z <= halfDepth; z += step) {
        points.push({
          x: obstacle.x + x + jitter(),
          y: obstacle.height + jitter(0.02),
          z: obstacle.z + z + jitter(),
        });
      }
    }
  });

  // 地面点：更稀疏，模拟扫描到的地面回波
  const half = MAPPING_WORLD_SIZE / 2 - 0.5;
  for (let x = -half; x <= half; x += 0.75) {
    for (let z = -half; z <= half; z += 0.75) {
      if (random() > 0.62) continue;
      points.push({ x: x + jitter(0.15), y: 0.02, z: z + jitter(0.15) });
    }
  }

  return points;
}
