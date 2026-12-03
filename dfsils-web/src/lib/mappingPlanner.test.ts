import { describe, expect, it } from 'vitest';
import {
  MAPPING_OBSTACLES,
  MAPPING_START,
  MAPPING_TARGETS,
  MAPPING_WORLD_SIZE,
  type SceneObstacle,
} from '../data/mappingScene';
import { planPath, type Obstacle, type Point2 } from './mappingPlanner';

const OPTIONS = { bounds: MAPPING_WORLD_SIZE / 2, cell: 0.5, inflate: 0.45 };

/** 航点必须落在膨胀后的障碍物之外，且在世界边界内 */
function expectClear(points: Point2[], obstacles: SceneObstacle[], inflate = 0.45): void {
  points.forEach((point) => {
    expect(Math.abs(point.x)).toBeLessThanOrEqual(MAPPING_WORLD_SIZE / 2);
    expect(Math.abs(point.z)).toBeLessThanOrEqual(MAPPING_WORLD_SIZE / 2);
    obstacles.forEach((obstacle) => {
      const inside =
        Math.abs(point.x - obstacle.x) <= obstacle.width / 2 + inflate &&
        Math.abs(point.z - obstacle.z) <= obstacle.depth / 2 + inflate;
      expect(inside, `${obstacle.label} 与航点 ${point.x},${point.z} 重叠`).toBe(false);
    });
  });
}

describe('planPath', () => {
  it('开阔区域直接连到目标，只保留一个航点', () => {
    const start = { x: -8, z: -8 };
    const goal = { x: -4, z: -8 };
    const path = planPath(start, goal, MAPPING_OBSTACLES, OPTIONS);
    expect(path).toEqual([{ x: goal.x, z: goal.z }]);
  });

  it('目标落在障碍物内时返回空数组', () => {
    const goal = { x: MAPPING_OBSTACLES[0].x, z: MAPPING_OBSTACLES[0].z };
    expect(planPath(MAPPING_START, goal, MAPPING_OBSTACLES, OPTIONS)).toEqual([]);
  });

  it('隔断墙挡路时绕行，且航点全部避开障碍', () => {
    const start = { x: -8, z: 2 };
    const goal = { x: -8, z: 8.5 };
    const path = planPath(start, goal, MAPPING_OBSTACLES, OPTIONS);
    expect(path.length).toBeGreaterThan(1);
    expect(path[path.length - 1]).toEqual(goal);
    expectClear(path, MAPPING_OBSTACLES);
  });

  it('四个预设目标点均可达', () => {
    MAPPING_TARGETS.forEach((target) => {
      const path = planPath(MAPPING_START, target.point, MAPPING_OBSTACLES, OPTIONS);
      expect(path.length, `${target.label} 应可规划`).toBeGreaterThan(0);
      expectClear(path, MAPPING_OBSTACLES);
    });
  });

  it('没有障碍物时不会额外膨胀出多余航点', () => {
    const empty: Obstacle[] = [];
    const start = { x: -8, z: -8 };
    const goal = { x: 6, z: 6 };
    const path = planPath(start, goal, empty, OPTIONS);
    expect(path).toEqual([goal]);
  });
});
