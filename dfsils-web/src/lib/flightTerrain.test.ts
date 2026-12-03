import { describe, expect, it } from 'vitest';
import { ROUTE_RADIUS, buildTerrainRoute, terrainHeightAt } from './flightTerrain';
import type { TwinFrame } from './twinReplay';

function makeFrames(count: number): TwinFrame[] {
  return Array.from({ length: count }, (_, index) => ({
    t: index * 0.5,
    p: [index * 0.45, Math.sin(index / 8) * 5, -(8 + Math.sin(index / 12) * 3)],
    q: [1, 0, 0, 0],
    m: [0.5, 0.5, 0.5, 0.5],
  }));
}

describe('三维地形与航线', () => {
  it('地形高度是确定性的有限值', () => {
    const samples = [
      [0, 0],
      [3.2, -1.7],
      [-5.5, 4.1],
      [11, 9],
    ];
    samples.forEach(([x, z]) => {
      const height = terrainHeightAt(x, z);
      expect(Number.isFinite(height)).toBe(true);
      expect(Math.abs(height)).toBeLessThan(2.5);
    });
    expect(terrainHeightAt(2, 3)).toBeCloseTo(terrainHeightAt(2, 3), 10);
  });

  it('帧数不足时不出航线', () => {
    expect(buildTerrainRoute([])).toBeNull();
    expect(buildTerrainRoute(makeFrames(1))).toBeNull();
  });

  it('航线铺在地形范围内且高于地形，起终点与采样数正确', () => {
    const frames = makeFrames(500);
    const route = buildTerrainRoute(frames);

    expect(route).not.toBeNull();
    if (!route) return;

    expect(route.points.length).toBeLessThanOrEqual(221);
    expect(route.points.length).toBeGreaterThan(2);
    expect(route.colors).toHaveLength(route.points.length);
    route.points.forEach(([x, y, z]) => {
      // 横向落在航线半径内，纵向始终高于该点的地形
      expect(Math.abs(x)).toBeLessThanOrEqual(ROUTE_RADIUS + 0.01);
      expect(Math.abs(z)).toBeLessThanOrEqual(ROUTE_RADIUS + 0.01);
      expect(y).toBeGreaterThan(terrainHeightAt(x, z) + 1.5);
    });
    expect(route.start).toEqual(route.points[0]);
    expect(route.end).toEqual(route.points[route.points.length - 1]);
    expect(route.maxSpeedMs).toBeGreaterThan(0);
  });
});
