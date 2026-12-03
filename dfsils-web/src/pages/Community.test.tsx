import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureAuth } from '../api/auth';
import {
  createEntry,
  fetchEntries,
  fetchMyEntries,
  fetchReports,
  fetchReviewQueue,
  playEntry,
} from '../api/community';
import { useAppStore } from '../store/useAppStore';
import Community from './Community';

vi.mock('../api/auth', () => ({ ensureAuth: vi.fn() }));

vi.mock('../api/rooms', () => ({ createRoom: vi.fn() }));

vi.mock('../api/community', () => ({
  CATEGORY_LABELS: { GENERAL: '综合', HARDWARE: '硬件结构', PROTOCOL: '通信协议', CODE: '飞控代码' },
  COMMUNITY_CATEGORIES: [
    { value: 'GENERAL', label: '综合' },
    { value: 'HARDWARE', label: '硬件结构' },
    { value: 'PROTOCOL', label: '通信协议' },
    { value: 'CODE', label: '飞控代码' },
  ],
  REPORT_REASONS: [{ value: 'SPAM', label: '垃圾广告' }],
  REPORT_REASON_LABELS: { SPAM: '垃圾广告' },
  STATUS_LABELS: { PENDING: '待审核', PUBLISHED: '已发布', REJECTED: '已驳回', REMOVED: '已下架' },
  createEntry: vi.fn(),
  fetchEntries: vi.fn(),
  fetchLeaderboard: vi.fn(),
  fetchMyEntries: vi.fn(),
  fetchReports: vi.fn(),
  fetchReviewQueue: vi.fn(),
  likeEntry: vi.fn(),
  playEntry: vi.fn(),
  reportEntry: vi.fn(),
  resolveReport: vi.fn(),
  reviewEntry: vi.fn(),
  withdrawEntry: vi.fn(),
}));

const entry = {
  id: 'e_1',
  authorId: 'u_peer',
  authorName: 'learner_def',
  title: '电调信号线该接在哪',
  category: 'HARDWARE',
  difficulty: 2,
  question: '电调信号线接到飞控的哪类输出？',
  options: ['PWM 输出', '电源输入', 'GPS 接口'],
  status: 'PUBLISHED',
  reviewNote: null,
  playCount: 3,
  correctCount: 2,
  likeCount: 1,
  createdAt: '2026-10-26T08:00:00Z',
  publishedAt: '2026-10-26T08:00:00Z',
};

const authUser = (role = 'LEARNER') => ({
  id: 'u_test',
  username: 'learner_abc',
  email: null,
  role,
  xp: 0,
  level: 1,
});

const renderCommunity = () =>
  render(
    <MemoryRouter>
      <Community />
    </MemoryRouter>,
  );

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test' });
  vi.mocked(ensureAuth).mockReset().mockResolvedValue({
    token: 'tok_1',
    deviceKey: 'dev_1',
    expiresAt: Date.now() + 3600_000,
    user: authUser(),
  });
  vi.mocked(fetchEntries).mockReset().mockResolvedValue([entry]);
  vi.mocked(fetchMyEntries).mockReset().mockResolvedValue([]);
  vi.mocked(fetchReviewQueue).mockReset().mockResolvedValue([]);
  vi.mocked(fetchReports).mockReset().mockResolvedValue([]);
  vi.mocked(playEntry).mockReset();
  vi.mocked(createEntry).mockReset();
});

describe('社区广场', () => {
  it('展示公开题目列表与统计', async () => {
    renderCommunity();

    expect(await screen.findByText('电调信号线该接在哪')).toBeInTheDocument();
    expect(screen.getByText('1 道题')).toBeInTheDocument();
    expect(screen.getByText('2/3 正确')).toBeInTheDocument();
    expect(
      screen.getByText('选择左侧任意题目查看题干并作答，正确答案与解析会在提交后显示。'),
    ).toBeInTheDocument();
  });

  it('空列表引导去发布题目', async () => {
    vi.mocked(fetchEntries).mockResolvedValueOnce([]);

    renderCommunity();

    expect(
      await screen.findByText(
        '还没有已发布的题目。去「发布题目」提交第一道题，审核通过后会出现在这里。',
      ),
    ).toBeInTheDocument();
  });

  it('选中题目后作答并看到正确答案与解析', async () => {
    vi.mocked(playEntry).mockResolvedValueOnce({
      entryId: 'e_1',
      selectedIndex: 0,
      answerIndex: 0,
      correct: true,
      explanation: '信号线接飞控的 PWM/M4 输出。',
      xpAwarded: 10,
      alreadyCredited: false,
      playCount: 4,
    });

    renderCommunity();
    fireEvent.click(await screen.findByText('电调信号线该接在哪'));

    expect(screen.getByText('电调信号线接到飞控的哪类输出？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /PWM 输出/ }));

    await waitFor(() => expect(playEntry).toHaveBeenCalledWith('e_1', 0));
    expect(await screen.findByText('回答正确')).toBeInTheDocument();
    expect(screen.getByText('信号线接飞控的 PWM/M4 输出。')).toBeInTheDocument();
    expect(screen.getByText('+10 XP')).toBeInTheDocument();
    expect(screen.getByText('答对 +10 XP')).toBeInTheDocument();
  });

  it('题目绑定知识点后可在详情里回链到知识库', async () => {
    vi.mocked(fetchEntries).mockResolvedValueOnce([{ ...entry, nodeKey: 'hardware/motor' }]);
    useAppStore.setState({
      activePartId: null,
      knowledgeNodes: [
        {
          id: 'motor_01',
          title: '无刷电机',
          category: 'HARDWARE',
          difficulty: 2,
          content: '',
          nodeKey: 'hardware/motor',
        },
      ],
    });

    renderCommunity();
    fireEvent.click(await screen.findByText('电调信号线该接在哪'));

    const link = screen.getByRole('button', { name: /关联知识点：无刷电机/ });
    fireEvent.click(link);

    expect(useAppStore.getState().activePartId).toBe('motor_01');
  });

  it('普通学习者看不到审核台', async () => {
    renderCommunity();

    await screen.findByText('电调信号线该接在哪');
    expect(screen.queryByRole('button', { name: '审核台' })).toBeNull();
  });

  it('管理员可以在审核台读取队列', async () => {
    vi.mocked(ensureAuth).mockResolvedValue({
      token: 'tok_admin',
      deviceKey: 'dev_1',
      expiresAt: Date.now() + 3600_000,
      user: authUser('ADMIN'),
    });

    renderCommunity();

    fireEvent.click(await screen.findByRole('button', { name: '审核台' }));

    await waitFor(() => expect(fetchReviewQueue).toHaveBeenCalledTimes(1));
    expect(fetchReports).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('暂无待审题目。')).toBeInTheDocument();
    expect(screen.getByText('暂无待处理举报。')).toBeInTheDocument();
  });

  it('发布表单先做本地校验，通过后提交并提示待审核', async () => {
    vi.mocked(createEntry).mockResolvedValueOnce({ ...entry, status: 'PENDING' });

    renderCommunity();
    fireEvent.click(await screen.findByRole('button', { name: '发布题目' }));
    fireEvent.click(screen.getByRole('button', { name: '提交审核' }));

    expect(screen.getByText('标题至少 4 个字符')).toBeInTheDocument();
    expect(createEntry).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('例如：PX4 中 EKF2 的作用是什么？'), {
      target: { value: 'EKF2 的作用是什么' },
    });
    fireEvent.change(screen.getByPlaceholderText('描述场景并给出一个问题'), {
      target: { value: 'PX4 中 EKF2 主要负责什么？' },
    });
    fireEvent.change(screen.getByPlaceholderText('选项 A'), { target: { value: '状态估计' } });
    fireEvent.change(screen.getByPlaceholderText('选项 B'), { target: { value: '日志存储' } });
    fireEvent.change(screen.getByPlaceholderText('选项 C'), { target: { value: '参数校验' } });
    fireEvent.change(screen.getByPlaceholderText('选项 D'), { target: { value: '遥控校准' } });

    fireEvent.click(screen.getByRole('button', { name: '提交审核' }));

    await waitFor(() => expect(createEntry).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createEntry).mock.calls[0][0]).toMatchObject({
      title: 'EKF2 的作用是什么',
      category: 'GENERAL',
      difficulty: 2,
      question: 'PX4 中 EKF2 主要负责什么？',
      answerIndex: 0,
    });
    expect(await screen.findByText('题目已提交，等待管理员审核')).toBeInTheDocument();
    expect(await screen.findByText('这里还没有题目。去「发布题目」提交后就能跟踪审核状态。')).toBeInTheDocument();
  });
});
