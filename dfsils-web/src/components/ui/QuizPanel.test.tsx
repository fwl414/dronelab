import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchNodeQuizzes, submitQuizAttempt } from '../../api/quiz';
import { fetchUser } from '../../api/user';
import { useAppStore } from '../../store/useAppStore';
import { QuizPanel } from './QuizPanel';

vi.mock('../../api/quiz', async () => {
  const actual = await vi.importActual<typeof import('../../api/quiz')>('../../api/quiz');
  return { ...actual, fetchNodeQuizzes: vi.fn(), submitQuizAttempt: vi.fn() };
});
vi.mock('../../api/user', () => ({ fetchUser: vi.fn(), ensureUser: vi.fn(), gainXp: vi.fn() }));
// 提作答会顺带刷新关卡进度，测试里不真正发请求
vi.mock('../../api/review', () => ({ fetchProgress: vi.fn().mockResolvedValue([]) }));

const quiz = {
  id: 'q_110',
  nodeId: 'serial_01',
  question: '两个串口设备通信前必须保持一致的是？',
  options: ['线材颜色', '波特率与帧格式', '供电电压', '引脚数量'],
};

const attempt = (overrides: Partial<Awaited<ReturnType<typeof submitQuizAttempt>>> = {}) => ({
  quizId: 'q_110',
  nodeId: 'serial_01',
  selectedIndex: 1,
  answerIndex: 1,
  correct: true,
  explanation: 'UART 双方波特率必须一致。',
  xpAwarded: 10,
  alreadyCredited: false,
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_1', xp: 0, playerLevel: 1 });
  vi.mocked(fetchNodeQuizzes).mockReset().mockResolvedValue([quiz]);
  vi.mocked(submitQuizAttempt).mockReset().mockResolvedValue(attempt());
  vi.mocked(fetchUser).mockReset().mockResolvedValue({
    id: 'u_1',
    username: 'learner',
    xp: 10,
    level: 1,
  });
});

describe('随堂练习', () => {
  it('加载到题库后展示题干与全部选项', async () => {
    render(<QuizPanel nodeId="serial_01" />);

    expect(
      await screen.findByText('1. 两个串口设备通信前必须保持一致的是？'),
    ).toBeInTheDocument();
    expect(screen.getByText('波特率与帧格式')).toBeInTheDocument();
    expect(screen.getByText('1 题 · 首次答对 +10 XP')).toBeInTheDocument();
  });

  it('答对后展示解析、加分并用服务端 XP 校准本地状态', async () => {
    render(<QuizPanel nodeId="serial_01" />);

    fireEvent.click(await screen.findByText('波特率与帧格式'));

    expect(submitQuizAttempt).toHaveBeenCalledWith('q_110', 'u_1', 1);
    expect(await screen.findByText('答对了，+10 XP')).toBeInTheDocument();
    expect(screen.getByText('UART 双方波特率必须一致。')).toBeInTheDocument();
    await waitFor(() => expect(useAppStore.getState().xp).toBe(10));
    expect(fetchUser).toHaveBeenCalledWith('u_1');
  });

  it('答错后公布正确答案与解析，且不加分', async () => {
    vi.mocked(submitQuizAttempt).mockResolvedValueOnce(
      attempt({ selectedIndex: 0, correct: false, xpAwarded: 0 }),
    );

    render(<QuizPanel nodeId="serial_01" />);
    fireEvent.click(await screen.findByText('线材颜色'));

    expect(await screen.findByText('答错了，正确答案是 B')).toBeInTheDocument();
    expect(fetchUser).not.toHaveBeenCalled();
    expect(useAppStore.getState().xp).toBe(0);
  });

  it('答题后选项被锁定，不会重复提交', async () => {
    render(<QuizPanel nodeId="serial_01" />);

    fireEvent.click(await screen.findByText('波特率与帧格式'));
    await screen.findByText('答对了，+10 XP');

    fireEvent.click(screen.getByText('供电电压'));

    expect(submitQuizAttempt).toHaveBeenCalledTimes(1);
  });

  it('没有后端用户时提示无法记分并禁用选项', async () => {
    useAppStore.setState({ userId: null });

    render(<QuizPanel nodeId="serial_01" />);

    expect(await screen.findByText('未连接后端，作答无法记分。')).toBeInTheDocument();
    const disabled = screen.getByText('波特率与帧格式').closest('button');
    expect(disabled).toBeDisabled();

    fireEvent.click(screen.getByText('波特率与帧格式'));
    expect(submitQuizAttempt).not.toHaveBeenCalled();
  });

  it('题库为空或加载失败时整块隐藏', async () => {
    vi.mocked(fetchNodeQuizzes).mockRejectedValueOnce(new Error('404'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { container } = render(<QuizPanel nodeId="missing" />);

    await waitFor(() => expect(console.warn).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
