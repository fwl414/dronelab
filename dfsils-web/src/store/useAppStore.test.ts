import { beforeEach, describe, expect, it } from 'vitest';
import { getLevelProgress, useAppStore } from './useAppStore';

const resetStore = () =>
  useAppStore.setState({
    activePartId: null,
    userId: null,
    xp: 0,
    playerLevel: 1,
    discoveredPartIds: [],
    mentorOpen: false,
    mentorPrefill: null,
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

describe('AI 导师入口', () => {
  beforeEach(resetStore);

  it('带问题打开导师时同时设置预填内容', () => {
    useAppStore.getState().openMentorWithQuestion('  讲解 PX4 的 SITL 仿真  ');

    expect(useAppStore.getState()).toMatchObject({
      mentorOpen: true,
      mentorPrefill: '讲解 PX4 的 SITL 仿真',
    });
  });

  it('空问题只打开导师，不写入预填内容', () => {
    useAppStore.getState().openMentorWithQuestion('   ');

    expect(useAppStore.getState().mentorOpen).toBe(true);
    expect(useAppStore.getState().mentorPrefill).toBeNull();
  });

  it('导师读取后清空预填内容，避免重复填入', () => {
    useAppStore.getState().openMentorWithQuestion('问题');
    useAppStore.getState().clearMentorPrefill();

    expect(useAppStore.getState().mentorPrefill).toBeNull();
    expect(useAppStore.getState().mentorOpen).toBe(true);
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
