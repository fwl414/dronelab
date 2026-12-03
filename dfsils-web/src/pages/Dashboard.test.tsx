import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchUser } from '../api/user';
import { mockKnowledge } from '../data/mockKnowledge';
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
    knowledgeNodes: mockKnowledge,
    progressNodes: [],
    activePartId: null,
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
    // 部件总数取自配件库（17 个），不再是写死的 3
    expect(
      screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === '2 / 17'),
    ).toBeInTheDocument();
    expect(screen.getByText('已与账号进度同步')).toBeInTheDocument();
  });

  it('首屏把接线训练作为主入口，并保留继续学习入口', () => {
    renderDashboard();

    expect(screen.getByRole('link', { name: /开始接线训练/ })).toHaveAttribute('href', '/sandbox');
    expect(screen.getByRole('button', { name: /开始第一课/ })).toBeInTheDocument();
  });

  it('历史遗留的未知部件 ID 不计入已发现数，避免超过总数', () => {
    useAppStore.setState({
      discoveredPartIds: ['motor_01', 'fc_01', 'legacy_part_999'],
    });

    renderDashboard();

    expect(
      screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === '2 / 17'),
    ).toBeInTheDocument();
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
    expect(screen.getByText('本地进度（未连接后端）')).toBeInTheDocument();
  });

  it('有未完成的已解锁关卡时提供“继续上次学习”入口', () => {
    useAppStore.setState({
      knowledgeNodes: [
        { id: 'motor_01', title: '无刷电机', category: 'HARDWARE', difficulty: 2, content: '' },
        { id: 'esc_01', title: '电调（ESC）与动力输出', category: 'HARDWARE', difficulty: 2, content: '' },
      ],
      progressNodes: [
        {
          nodeId: 'motor_01',
          title: '无刷电机',
          category: 'HARDWARE',
          difficulty: 2,
          unlocked: true,
          completed: true,
          weak: false,
          quizTotal: 3,
          quizCorrect: 3,
        },
        {
          nodeId: 'esc_01',
          title: '电调（ESC）与动力输出',
          category: 'HARDWARE',
          difficulty: 2,
          unlocked: true,
          completed: false,
          weak: false,
          quizTotal: 3,
          quizCorrect: 0,
        },
      ],
    });

    renderDashboard();

    // 按钮文案同时带出目标关卡，避免用户不知道会从哪里继续
    expect(
      screen.getByRole('button', { name: /继续上次学习.*电调（ESC）与动力输出/ }),
    ).toBeInTheDocument();
  });

  it('路线卡按分类统计已发布知识点，并链到关卡导航', () => {
    renderDashboard();

    const hardwareCard = screen.getByRole('link', { name: /硬件装配路线/ });
    const linkCard = screen.getByRole('link', { name: /通信链路路线/ });
    const softwareCard = screen.getByRole('link', { name: /飞控软件路线/ });

    // 统计随知识点数据自动更新：实验室真机与官方文档进阶节点均已并入离线库
    expect(within(hardwareCard).getByText(/28 个关卡/)).toBeInTheDocument();
    expect(within(linkCard).getByText(/26 个关卡/)).toBeInTheDocument();
    expect(within(softwareCard).getByText(/9 个关卡/)).toBeInTheDocument();
    expect(hardwareCard).toHaveAttribute('href', '/route/hardware');
  });
});
