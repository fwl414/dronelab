import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gainXp, recordDiscovery } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import Lab from './Lab';

// jsdom 没有 WebGL：Canvas 渲染空节点，只保留右侧图例的真实交互
vi.mock('@react-three/fiber', () => ({ Canvas: () => null }));
vi.mock('@react-three/drei', () => ({
  ContactShadows: () => null,
  OrbitControls: () => null,
  RoundedBox: () => null,
}));
vi.mock('../api/user', () => ({
  gainXp: vi.fn(),
  recordDiscovery: vi.fn(),
}));

const clickPart = async (title: string) => {
  const button = screen.getByText(title).closest('button');
  if (!button) throw new Error(`未找到部件按钮：${title}`);
  await act(async () => {
    fireEvent.click(button);
  });
};

beforeEach(() => {
  useAppStore.setState({
    activePartId: null,
    userId: 'u_test',
    xp: 0,
    playerLevel: 1,
    discoveredPartIds: [],
  });
  vi.mocked(gainXp).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 5,
    level: 1,
  });
  vi.mocked(recordDiscovery).mockReset().mockResolvedValue(undefined);
});

describe('Lab 首次发现奖励', () => {
  it('首次点击部件加 5 XP、写发现记录并打开抽屉', async () => {
    render(<Lab />);

    await clickPart('无刷电机');

    expect(useAppStore.getState().xp).toBe(5);
    expect(useAppStore.getState().discoveredPartIds).toEqual(['motor_01']);
    expect(useAppStore.getState().activePartId).toBe('motor_01');
    expect(gainXp).toHaveBeenCalledWith('u_test', 5);
    expect(recordDiscovery).toHaveBeenCalledWith('u_test', 'motor_01');
  });

  it('重复点击同一部件不再加分，也不重复写记录', async () => {
    render(<Lab />);

    await clickPart('飞控（CUAV / Pixhawk）');
    await clickPart('飞控（CUAV / Pixhawk）');

    expect(useAppStore.getState().xp).toBe(5);
    expect(gainXp).toHaveBeenCalledTimes(1);
    expect(recordDiscovery).toHaveBeenCalledTimes(1);
  });

  it('已发现部件（服务端恢复的集合）点击后只选中不加分', async () => {
    useAppStore.setState({ discoveredPartIds: ['motor_01'] });
    render(<Lab />);

    await clickPart('无刷电机');

    expect(useAppStore.getState().xp).toBe(0);
    expect(gainXp).not.toHaveBeenCalled();
    expect(recordDiscovery).not.toHaveBeenCalled();
    expect(useAppStore.getState().activePartId).toBe('motor_01');
  });

  it('未取得后端用户时只记本地 XP，不发请求', async () => {
    useAppStore.setState({ userId: null });
    render(<Lab />);

    await clickPart('GPS / RTK 天线');

    expect(useAppStore.getState().xp).toBe(5);
    expect(useAppStore.getState().discoveredPartIds).toEqual(['gps_01']);
    expect(gainXp).not.toHaveBeenCalled();
    expect(recordDiscovery).not.toHaveBeenCalled();
  });

  it('四支螺旋桨各自独立发现，互不合并为电机', async () => {
    render(<Lab />);

    await clickPart('前右螺旋桨（CCW）');
    await clickPart('后左螺旋桨（CCW）');

    expect(useAppStore.getState().discoveredPartIds).toEqual(['prop_fr', 'prop_bl']);
    expect(useAppStore.getState().activePartId).toBe('prop_bl');
    expect(gainXp).toHaveBeenCalledTimes(2);
    expect(recordDiscovery).toHaveBeenNthCalledWith(1, 'u_test', 'prop_fr');
    expect(recordDiscovery).toHaveBeenNthCalledWith(2, 'u_test', 'prop_bl');
  });

  it('XP 接口失败时保留本地加分，不抛到 UI', async () => {
    vi.mocked(gainXp).mockRejectedValueOnce(new Error('network down'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(<Lab />);

    await clickPart('无刷电机');

    expect(useAppStore.getState().xp).toBe(5);
    expect(useAppStore.getState().discoveredPartIds).toEqual(['motor_01']);
  });
});
