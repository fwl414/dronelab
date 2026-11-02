import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import Dashboard from './Dashboard';

vi.mock('../api/user', () => ({ fetchUser: vi.fn() }));

const renderDashboard = () =>
  render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
  );

beforeEach(() => {
  useAppStore.setState({
    userId: 'u_test',
    xp: 120,
    playerLevel: 2,
    discoveredPartIds: ['motor_01', 'fc_01'],
  });
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 120,
    level: 2,
  });
});

describe('星图页真实进度', () => {
  it('展示 store 中的 XP、等级、本级进度与已发现部件', () => {
    renderDashboard();

    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.getByText('Lv.2 · 选择你的航线')).toBeInTheDocument();
    expect(screen.getByText('20%')).toBeInTheDocument();
    expect(screen.getByText('还差 80 XP 升级')).toBeInTheDocument();
    // 「2 / 3」被拆成数字与单位两个节点，按元素整体文本匹配
    expect(
      screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === '2 / 3'),
    ).toBeInTheDocument();
    expect(screen.getByText('来自 GET /api/users/{id}')).toBeInTheDocument();
  });

  it('进入页面时按 userId 向服务端校准一次并写回 store', async () => {
    vi.mocked(fetchUser).mockResolvedValueOnce({
      id: 'u_test',
      username: 'learner_test',
      xp: 135,
      level: 2,
    });

    renderDashboard();

    await waitFor(() => expect(useAppStore.getState().xp).toBe(135));
    expect(fetchUser).toHaveBeenCalledWith('u_test');
    expect(screen.getByText('135')).toBeInTheDocument();
    expect(screen.getByText('35%')).toBeInTheDocument();
  });

  it('刷新失败时保留本地快照，不打断页面', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(fetchUser).mockRejectedValueOnce(new Error('network down'));

    renderDashboard();

    await waitFor(() => expect(fetchUser).toHaveBeenCalled());
    expect(useAppStore.getState().xp).toBe(120);
    expect(screen.getByText('120')).toBeInTheDocument();
  });

  it('尚无后端用户时不发请求，并提示数据来源为本地', () => {
    useAppStore.setState({ userId: null });

    renderDashboard();

    expect(fetchUser).not.toHaveBeenCalled();
    expect(screen.getByText('本地进度（后端未连接）')).toBeInTheDocument();
  });

  it('路线卡按分类统计已发布知识点，并链到关卡导航', () => {
    renderDashboard();

    // 默认 Mock 数据：硬件 13 个（电机、飞控、机载计算机、电池、电池仓、机架、起落架、电调、电源模块 + 四支螺旋桨）、协议 4 个、代码 0 个
    expect(screen.getByText('13 个关卡')).toBeInTheDocument();
    expect(screen.getByText('4 个关卡')).toBeInTheDocument();
    expect(screen.getByText('该路线暂无已发布知识点')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /硬件装配路线/ })).toHaveAttribute(
      'href',
      '/route/hardware',
    );
  });
});
