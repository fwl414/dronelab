import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchInterviewStats, type InterviewStats } from '../api/interview';
import { useAppStore } from '../store/useAppStore';
import Report from './Report';

vi.mock('../api/interview', () => ({ fetchInterviewStats: vi.fn() }));

const stats: InterviewStats = {
  total_sessions: 3,
  finished_sessions: 2,
  aborted_sessions: 1,
  in_progress_sessions: 0,
  scored_sessions: 2,
  average_score: 78.5,
  best_score: 88,
  latest: null,
  trend: [],
  dimension_averages: null,
  grade_counts: {},
  scoring_mode_counts: {},
  low_evidence_total: 0,
  weak_nodes: [
    { node_id: 'ekf_01', title: 'EKF 状态估计', category: 'CODE', score: 5.2, count: 2 },
  ],
};

const renderReport = () =>
  render(
    <MemoryRouter>
      <Report />
    </MemoryRouter>,
  );

beforeEach(() => {
  useAppStore.setState({
    userId: 'u_test',
    activePartId: null,
    knowledgeNodes: [
      { id: 'motor_01', title: '无刷电机', category: 'HARDWARE', difficulty: 2, content: '' },
      { id: 'esc_01', title: '电调（ESC）与动力输出', category: 'HARDWARE', difficulty: 2, content: '' },
      { id: 'mavlink_01', title: 'MAVLink 消息与通信', category: 'PROTOCOL', difficulty: 2, content: '' },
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
        weak: true,
        quizTotal: 3,
        quizCorrect: 1,
      },
      {
        nodeId: 'mavlink_01',
        title: 'MAVLink 消息与通信',
        category: 'PROTOCOL',
        difficulty: 2,
        unlocked: true,
        completed: true,
        weak: false,
        quizTotal: 3,
        quizCorrect: 3,
      },
    ],
  });
  vi.mocked(fetchInterviewStats).mockReset().mockResolvedValue(stats);
});

describe('学习成果报告', () => {
  it('汇总路线通关、面试评分与练习正确率', async () => {
    renderReport();

    expect(screen.getByText('学习成果报告')).toBeInTheDocument();
    expect(
      screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === '2 / 3'),
    ).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();
    expect(screen.getByText('7 / 9 次作答正确 · 1 个待巩固')).toBeInTheDocument();
    expect(await screen.findByText('78.5')).toBeInTheDocument();
    expect(screen.getByText('2 次已评分 · 最高 88')).toBeInTheDocument();
    expect(screen.getByText('数据口径：路线进度来自关卡作答记录，面试评分来自已完成的模拟面试；两者为独立统计，不互相折算。')).toBeInTheDocument();
  });

  it('错题与面试薄弱点都能跳回对应路线', async () => {
    renderReport();

    fireEvent.click(
      screen.getByRole('button', { name: /电调（ESC）与动力输出/ }),
    );
    expect(useAppStore.getState().activePartId).toBe('esc_01');

    fireEvent.click(await screen.findByRole('button', { name: /EKF 状态估计/ }));
    expect(useAppStore.getState().activePartId).toBe('ekf_01');
  });

  it('没有登录用户时只展示本地进度，不请求面试统计', () => {
    useAppStore.setState({ userId: null });

    renderReport();

    expect(fetchInterviewStats).not.toHaveBeenCalled();
    expect(screen.getByText('完成一次模拟面试后显示评分')).toBeInTheDocument();
  });
});
