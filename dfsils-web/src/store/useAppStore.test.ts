import { beforeEach, describe, expect, it } from 'vitest';
import { getLevelProgress, useAppStore } from './useAppStore';

const resetStore = () =>
  useAppStore.setState({
    activePartId: null,
    userId: null,
    xp: 0,
    playerLevel: 1,
    discoveredPartIds: [],
  });

describe('XP 与等级', () => {
  beforeEach(resetStore);

  it('累计 100 XP 时升到 2 级', () => {
    useAppStore.getState().addXp(60);
    expect(useAppStore.getState().xp).toBe(60);
    expect(useAppStore.getState().playerLevel).toBe(1);

    useAppStore.getState().addXp(50);
    expect(useAppStore.getState().xp).toBe(110);
    expect(useAppStore.getState().playerLevel).toBe(2);
  });

  it('等级内进度按 XP 取模计算', () => {
    expect(getLevelProgress(0)).toBe(0);
    expect(getLevelProgress(50)).toBe(0.5);
    expect(getLevelProgress(110)).toBeCloseTo(0.1);
  });

  it('setUser 用服务端数值覆盖本地 XP 与等级', () => {
    useAppStore.getState().addXp(30);
    useAppStore.getState().setUser({ id: 'u_9', xp: 250, level: 3 });

    expect(useAppStore.getState()).toMatchObject({
      userId: 'u_9',
      xp: 250,
      playerLevel: 3,
    });
  });
});

describe('已发现部件', () => {
  beforeEach(resetStore);

  it('重复标记同一部件不会产生重复项', () => {
    const { markDiscovered } = useAppStore.getState();
    markDiscovered('motor_01');
    markDiscovered('motor_01');
    markDiscovered('fc_01');

    expect(useAppStore.getState().discoveredPartIds).toEqual(['motor_01', 'fc_01']);
  });

  it('setDiscoveredPartIds 用服务端结果整体替换', () => {
    useAppStore.getState().markDiscovered('motor_01');
    useAppStore.getState().setDiscoveredPartIds(['gps_01']);

    expect(useAppStore.getState().discoveredPartIds).toEqual(['gps_01']);
  });

  it('选中部件与发现记录互不影响', () => {
    useAppStore.getState().setActivePartId('fc_01');
    useAppStore.getState().markDiscovered('fc_01');

    expect(useAppStore.getState().activePartId).toBe('fc_01');
    expect(useAppStore.getState().discoveredPartIds).toEqual(['fc_01']);
  });
});
