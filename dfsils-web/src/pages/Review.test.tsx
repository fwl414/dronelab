import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchMistakes, fetchTimeline } from '../api/review';
import { useAppStore } from '../store/useAppStore';
import Review from './Review';

vi.mock('../api/review', () => ({ fetchMistakes: vi.fn(), fetchTimeline: vi.fn() }));

const mistakes = [
  {
    quizId: 'q_110',
    nodeId: 'serial_01',
    nodeTitle: '串口与 FT232RL 转接',
    question: '两个串口设备通信前，必须保持一致的是？',
    options: ['线材颜色', '波特率与帧格式'],
    answerIndex: 1,
    explanation: 'UART 双方波特率必须一致。',
    wrongCount: 2,
    mastered: false,
    lastWrongAt: '2026-10-25T10:00:00Z',
  },
  {
    quizId: 'q_101',
    nodeId: 'motor_01',
    nodeTitle: '无刷电机',
    question: 'KV 值越大意味着什么？',
    options: ['扭矩越大', '空载转速越高、扭矩越小'],
    answerIndex: 1,
    explanation: 'KV 越高转速越高、可带动的桨越小。',
    wrongCount: 1,
    mastered: true,
    lastWrongAt: '2026-10-24T09:00:00Z',
  },
];

const timeline = [
  {
    id: 'log_1',
    sessionId: 'practice',
    actionType: 'PART_DISCOVER',
    payload: { nodeId: 'serial_01' },
    timestamp: '2026-10-25T09:00:00Z',
  },
  {
    id: 'log_2',
    sessionId: 'practice',
    actionType: 'QUIZ_ANSWER',
    payload: { quizId: 'q_110', correct: false },
    timestamp: '2026-10-25T10:00:00Z',
  },
  {
    id: 'log_3',
    sessionId: 'practice',
    actionType: 'QUIZ_ANSWER',
    payload: { quizId: 'q_101', correct: true },
    timestamp: '2026-10-25T11:00:00Z',
  },
];

beforeEach(() => {
  useAppStore.setState({
    userId: 'u_test',
    activePartId: null,
    progressNodes: [
      {
        nodeId: 'serial_01',
        title: '串口与 FT232RL 转接',
        category: 'PROTOCOL',
        difficulty: 2,
        unlocked: true,
        completed: true,
        quizTotal: 3,
        quizCorrect: 3,
        weak: false,
      },
      {
        nodeId: 'motor_01',
        title: '无刷电机',
        category: 'HARDWARE',
        difficulty: 2,
        unlocked: true,
        completed: false,
        quizTotal: 3,
        quizCorrect: 1,
        weak: true,
      },
    ],
  });
  vi.mocked(fetchMistakes).mockReset().mockResolvedValue(mistakes);
  vi.mocked(fetchTimeline).mockReset().mockResolvedValue(timeline);
});

describe('复盘中心', () => {
  it('展示真实错题本与黑匣子统计', async () => {
    render(<Review />);

    await waitFor(() => expect(fetchMistakes).toHaveBeenCalledWith('u_test'));

    expect(screen.getByText('共记录 2 道错题')).toBeInTheDocument();
    expect(screen.getByText('答错 2 次')).toBeInTheDocument();
    expect(screen.getByText('已订正')).toBeInTheDocument();
    expect(screen.getByText('两个串口设备通信前，必须保持一致的是？')).toBeInTheDocument();
    // 正确答案带解析
    expect(screen.getByText('UART 双方波特率必须一致。')).toBeInTheDocument();
    expect(
      screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === '1 / 2'),
    ).toBeInTheDocument();
  });

  it('时间轴可逐步回放并定位答错步骤', async () => {
    render(<Review />);

    await waitFor(() => expect(screen.getByText('1 / 3 步')).toBeInTheDocument());
    expect(screen.getAllByText('探索部件').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /下一步/ }));
    expect(screen.getByText('2 / 3 步')).toBeInTheDocument();
    expect(screen.getByText(/当前步骤：答错题目/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /上一步/ }));
    expect(screen.getByText('1 / 3 步')).toBeInTheDocument();
  });

  it('从错题回到对应知识点会打开详情抽屉', async () => {
    render(<Review />);

    await waitFor(() => expect(screen.getAllByText('回到知识点')).toHaveLength(2));
    fireEvent.click(screen.getAllByText('回到知识点')[0]);

    expect(useAppStore.getState().activePartId).toBe('serial_01');
  });

  it('黑匣子时间轴可回放接线沙盘步骤', async () => {
    vi.mocked(fetchTimeline).mockResolvedValue([
      {
        id: 'log_w1',
        sessionId: 'wiring',
        actionType: 'WIRE_CONNECT',
        payload: {
          taskId: 'telem2_ftdi',
          startPort: 'telem2_tx',
          endPort: 'ftdi_rx',
          correct: false,
        },
        timestamp: '2026-10-26T08:00:00Z',
      },
    ]);

    render(<Review />);

    await waitFor(() => expect(screen.getByText('接线接错')).toBeInTheDocument());
    // 明细同时出现在「当前步骤」与时间轴条目里
    expect(screen.getAllByText('telem2_tx → ftdi_rx')).toHaveLength(2);
  });

  it('后端用户未就绪时给出提示而不是空转', () => {
    useAppStore.setState({ userId: null });
    render(<Review />);

    expect(screen.getByText('后端用户尚未就绪，暂时无法读取复盘数据')).toBeInTheDocument();
    expect(fetchMistakes).not.toHaveBeenCalled();
  });
});
