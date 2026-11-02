import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchBadges, fetchBoss, submitBossAttempt } from '../api/game';
import type { BossOverview } from '../api/game';
import { fetchUser } from '../api/user';
import { useAppStore } from '../store/useAppStore';
import Boss from './Boss';

vi.mock('../api/game', () => ({
  fetchBoss: vi.fn(),
  submitBossAttempt: vi.fn(),
  fetchBadges: vi.fn(),
}));
vi.mock('../api/user', () => ({ fetchUser: vi.fn() }));

const boss = (overrides: Partial<BossOverview> = {}): BossOverview => ({
  boss: {
    id: 'boss_link_master',
    name: '链路之主',
    subtitle: 'Link Master',
    description: '综合硬件、协议与代码三个分类的最终考验。',
    passLine: 80,
    xpPerCorrect: 10,
    clearBonusXp: 40,
  },
  questions: [
    {
      quizId: 'q_hw',
      nodeId: 'motor_01',
      nodeTitle: '无刷电机',
      category: 'HARDWARE',
      categoryLabel: '硬件',
      difficulty: 4,
      question: '串口数据线接错会出现什么现象？',
      options: ['双方都只发不收', '正常通信', '电压升高', '自动交叉'],
    },
    {
      quizId: 'q_proto',
      nodeId: 'mavlink_01',
      nodeTitle: 'MAVLink',
      category: 'PROTOCOL',
      categoryLabel: '协议',
      difficulty: 3,
      question: 'MAVLink 心跳包的用途是什么？',
      options: ['声明链路存活状态', '传输视频流', '升级固件', '校准传感器'],
    },
  ],
  state: { defeated: false, attempts: 0, bestScore: 0, clearedAt: null },
  available: true,
  message: null,
  ...overrides,
});

const badges = () => ({
  badges: [
    {
      code: 'first_light',
      name: '初见曙光',
      description: '完成第一个知识点探索。',
      requirement: '探索 1 个节点',
      icon: 'compass',
      target: 1,
      progress: 1,
      earned: true,
    },
    {
      code: 'boss_slayer',
      name: 'Boss 终结者',
      description: '首次通关 Boss 战。',
      requirement: '通关 Boss 战',
      icon: 'swords',
      target: 1,
      progress: 0,
      earned: false,
    },
  ],
  earnedCount: 1,
  total: 2,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test', xp: 0, playerLevel: 1 });
  vi.mocked(fetchBoss).mockReset().mockResolvedValue(boss());
  vi.mocked(fetchBadges).mockReset().mockResolvedValue(badges());
  vi.mocked(submitBossAttempt).mockReset();
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_test',
    username: 'learner_test',
    xp: 60,
    level: 1,
  });
});

const renderPage = () => render(<Boss />);
const submitButton = () => screen.getByRole('button', { name: /开战|再次挑战/ });

describe('Boss 战', () => {
  it('加载 Boss 信息、题目与徽章进度', async () => {
    renderPage();

    await waitFor(() => expect(fetchBoss).toHaveBeenCalledWith('u_test'));
    await waitFor(() => expect(fetchBadges).toHaveBeenCalledWith('u_test'));

    expect(screen.getByText('链路之主')).toBeInTheDocument();
    expect(screen.getByText('未通关')).toBeInTheDocument();
    expect(screen.getByText('0/2')).toBeInTheDocument();
    expect(screen.getByText('串口数据线接错会出现什么现象？')).toBeInTheDocument();
    expect(screen.getByText('MAVLink 心跳包的用途是什么？')).toBeInTheDocument();
    expect(screen.getByText('已获得 1 / 2')).toBeInTheDocument();
    expect(screen.getByText('初见曙光')).toBeInTheDocument();
    expect(screen.getByText('Boss 终结者')).toBeInTheDocument();
  });

  it('未全部作答时按钮禁用，答完后提交答卷并展示判卷结果', async () => {
    vi.mocked(submitBossAttempt).mockResolvedValueOnce({
      bossId: 'boss_link_master',
      score: 100,
      correctCount: 2,
      total: 2,
      passLine: 80,
      passed: true,
      firstClear: true,
      defeated: true,
      bestScore: 100,
      xpAwarded: 60,
      bonusXp: 40,
      details: [
        {
          quizId: 'q_hw',
          question: '串口数据线接错会出现什么现象？',
          selectedIndex: 0,
          answerIndex: 0,
          correct: true,
          explanation: 'TX 接 TX 时双方都只发不收，因此数据线必须交叉。',
        },
        {
          quizId: 'q_proto',
          question: 'MAVLink 心跳包的用途是什么？',
          selectedIndex: 0,
          answerIndex: 0,
          correct: true,
          explanation: null,
        },
      ],
      feedback: '全部答对，链路之主已被击败。',
    });

    renderPage();
    await waitFor(() => expect(fetchBoss).toHaveBeenCalled());

    expect(await screen.findByRole('button', { name: /开战|再次挑战/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /双方都只发不收/ }));
    fireEvent.click(screen.getByRole('button', { name: /声明链路存活状态/ }));

    expect(submitButton()).toBeEnabled();

    fireEvent.click(submitButton());

    await waitFor(() =>
      expect(submitBossAttempt).toHaveBeenCalledWith(
        'u_test',
        [
          { quizId: 'q_hw', selectedIndex: 0 },
          { quizId: 'q_proto', selectedIndex: 0 },
        ],
        'boss_link_master',
      ),
    );

    expect(await screen.findByText('Boss 通关')).toBeInTheDocument();
    expect(screen.getAllByText('100').length).toBeGreaterThan(0);
    expect(screen.getByText('+60 XP')).toBeInTheDocument();
    expect(screen.getByText(/全部答对/)).toBeInTheDocument();
    expect(screen.getByText(/TX 接 TX 时双方都只发不收/)).toBeInTheDocument();
    expect(screen.getByText(/已通关/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /再次挑战/ })).toBeInTheDocument();
    expect(vi.mocked(fetchBadges).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('后端用户未就绪时提示无法提交，且不拉取徽章', async () => {
    useAppStore.setState({ userId: null });

    renderPage();
    await waitFor(() => expect(fetchBoss).toHaveBeenCalled());

    expect(screen.getByText(/后端用户尚未就绪/)).toBeInTheDocument();
    expect(fetchBadges).not.toHaveBeenCalled();
  });

  it('题目不足时展示后端给出的说明', async () => {
    vi.mocked(fetchBoss).mockResolvedValueOnce(
      boss({ available: false, message: '题库中 Boss 题目不足，请先完成随堂题。' }),
    );

    renderPage();

    expect(
      await screen.findByText('题库中 Boss 题目不足，请先完成随堂题。'),
    ).toBeInTheDocument();
  });

  it('徽章加载失败时保留题目并给出提示', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(fetchBadges).mockRejectedValueOnce(new Error('500'));

    renderPage();

    expect(await screen.findByText(/徽章数据加载失败/)).toBeInTheDocument();
    expect(screen.getByText('链路之主')).toBeInTheDocument();
  });

  it('徽章卡片区分已获得与未获得，并展示进度', async () => {
    renderPage();

    await waitFor(() => expect(fetchBadges).toHaveBeenCalledWith('u_test'));

    expect(await screen.findByText('已获得')).toBeInTheDocument();
    expect(screen.getByText('未获得')).toBeInTheDocument();
    expect(screen.getByText('探索 1 个节点')).toBeInTheDocument();
    expect(screen.getByText('1/1')).toBeInTheDocument();
    expect(screen.getByText('0/1')).toBeInTheDocument();
  });

  it('提交失败时保留题目并提示重试', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(submitBossAttempt).mockRejectedValueOnce(new Error('500'));

    renderPage();
    await waitFor(() => expect(fetchBoss).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole('button', { name: /双方都只发不收/ }));
    fireEvent.click(screen.getByRole('button', { name: /声明链路存活状态/ }));
    fireEvent.click(submitButton());

    expect(await screen.findByText('提交失败，请确认后端已启动')).toBeInTheDocument();
    expect(screen.getByText('串口数据线接错会出现什么现象？')).toBeInTheDocument();
    expect(screen.queryByText('Boss 通关')).not.toBeInTheDocument();
    expect(fetchUser).not.toHaveBeenCalled();
  });
});
