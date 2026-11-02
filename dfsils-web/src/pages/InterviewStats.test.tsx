import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchInterviewHistory,
  fetchInterviewReport,
  fetchInterviewStats,
} from '../api/interview';
import type { InterviewHistoryItem, InterviewReport, InterviewStats } from '../api/interview';
import { useAppStore } from '../store/useAppStore';
import InterviewStatsPage from './InterviewStats';

vi.mock('../api/interview', () => ({
  fetchInterviewHistory: vi.fn(),
  fetchInterviewStats: vi.fn(),
  fetchInterviewReport: vi.fn(),
}));

const finishedItem: InterviewHistoryItem = {
  id: 'is_finished01',
  job_role: 'FLIGHT_CONTROL_ENGINEER',
  status: 'FINISHED',
  question_total: 3,
  answered: 3,
  skipped_count: 0,
  total_score: 68,
  grade: '合格',
  weak_count: 1,
  scoring_mode: 'rule',
  created_at: '2026-10-24T00:00:00Z',
  finished_at: '2026-10-24T00:10:00Z',
};

const pendingItem: InterviewHistoryItem = {
  id: 'is_pending01',
  job_role: 'FLIGHT_CONTROL_ENGINEER',
  status: 'IN_PROGRESS',
  question_total: 3,
  answered: 1,
  skipped_count: 0,
  total_score: null,
  grade: null,
  weak_count: 0,
  scoring_mode: null,
  created_at: '2026-10-25T00:00:00Z',
  finished_at: null,
};

const abortedItem: InterviewHistoryItem = {
  id: 'is_aborted01',
  job_role: 'FLIGHT_CONTROL_ENGINEER',
  status: 'ABORTED',
  question_total: 3,
  answered: 2,
  skipped_count: 1,
  total_score: 60,
  grade: '待提升',
  weak_count: 1,
  scoring_mode: 'rule',
  created_at: '2026-10-26T00:00:00Z',
  finished_at: '2026-10-26T00:08:00Z',
};

const stats = (overrides: Partial<InterviewStats> = {}): InterviewStats => ({
  total_sessions: 2,
  finished_sessions: 1,
  aborted_sessions: 0,
  in_progress_sessions: 1,
  scored_sessions: 1,
  average_score: 68,
  best_score: 68,
  latest: {
    session_id: 'is_finished01',
    score: 68,
    grade: '合格',
    finished_at: '2026-10-24T00:10:00Z',
  },
  trend: [
    {
      session_id: 'is_finished01',
      score: 68,
      grade: '合格',
      finished_at: '2026-10-24T00:10:00Z',
    },
  ],
  dimension_averages: { knowledge: 0.78, logic: 0.72, expression: 0.8, depth: 0.65 },
  grade_counts: { 优秀: 0, 良好: 0, 合格: 1, 待提升: 0 },
  scoring_mode_counts: { rule: 1 },
  low_evidence_total: 1,
  weak_nodes: [
    { node_id: 'motor_01', title: '无刷电机', category: 'HARDWARE', score: 58, count: 2 },
  ],
  ...overrides,
});

const report = (overrides: Partial<InterviewReport> = {}): InterviewReport => ({
  sessionId: 'is_finished01',
  jobRole: 'FLIGHT_CONTROL_ENGINEER',
  status: 'FINISHED',
  totalScore: 68,
  grade: '合格',
  dimensions: { knowledge: 0.78, logic: 0.72, expression: 0.8, depth: 0.65 },
  perQuestion: [
    {
      questionId: 'iq_201',
      question: '简述无刷电机的换相原理。',
      answer: '六步换相……',
      score: 68,
      hits: ['霍尔'],
      misses: ['PWM'],
      feedback: '还缺 PWM。',
      sources: [],
      evidence: [],
      lowEvidence: false,
      followUpAnswers: [],
      dimension: 'KNOWLEDGE',
    },
  ],
  weakNodes: [{ nodeId: 'motor_01', title: '无刷电机', category: 'HARDWARE', score: 58 }],
  recommendations: [],
  degraded: true,
  scoringMode: 'rule',
  ragMode: 'lexical',
  lowEvidenceCount: 1,
  scoringNote: '未接入 LLM/向量库，本次为规则评分。',
  finishedAt: '2026-10-24T00:10:00Z',
  skippedCount: 0,
  skippedQuestions: [],
  ...overrides,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test' });
  vi.mocked(fetchInterviewHistory).mockReset().mockResolvedValue([finishedItem, pendingItem]);
  vi.mocked(fetchInterviewStats).mockReset().mockResolvedValue(stats());
  vi.mocked(fetchInterviewReport).mockReset().mockResolvedValue(report());
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <InterviewStatsPage />
    </MemoryRouter>,
  );

describe('面试历史与统计', () => {
  it('展示 KPI、趋势、维度、薄弱点与历史记录', async () => {
    renderPage();

    await waitFor(() => expect(fetchInterviewHistory).toHaveBeenCalledWith('u_test'));
    await waitFor(() => expect(fetchInterviewStats).toHaveBeenCalledWith('u_test'));
    // 等统计区块真正渲染，避免只等接口调用带来的竞态
    await screen.findByText('总场次');

    expect(screen.getByText('总场次')).toBeInTheDocument();
    expect(screen.getAllByText('已结束').length).toBeGreaterThan(0);
    expect(screen.getByText('已中止')).toBeInTheDocument();
    expect(screen.getAllByText('68').length).toBeGreaterThan(0);
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '面试总分走势' })).toBeInTheDocument();
    expect(screen.getByText('知识准确')).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();
    expect(screen.getByText('合格 1')).toBeInTheDocument();
    expect(screen.getByText('规则评分 1')).toBeInTheDocument();
    expect(screen.getByText(/1 道题检索依据不足/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /无刷电机/ })).toHaveAttribute(
      'href',
      '/route/hardware',
    );
    expect(screen.getByText('2 条')).toBeInTheDocument();
    expect(screen.getAllByText('已结束').length).toBeGreaterThan(0);
    expect(screen.getByText('进行中')).toBeInTheDocument();
  });

  it('没有记录时指标显示占位符并引导开始面试', async () => {
    vi.mocked(fetchInterviewHistory).mockResolvedValue([]);
    vi.mocked(fetchInterviewStats).mockResolvedValue(
      stats({
        total_sessions: 0,
        finished_sessions: 0,
        in_progress_sessions: 0,
        scored_sessions: 0,
        average_score: null,
        best_score: null,
        latest: null,
        trend: [],
        dimension_averages: null,
        grade_counts: {},
        scoring_mode_counts: {},
        low_evidence_total: 0,
        weak_nodes: [],
      }),
    );

    renderPage();

    expect(await screen.findByText('还没有面试记录。')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/还没有已评分的面试/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /去开始第一场模拟面试/ })).toHaveAttribute(
      'href',
      '/interview',
    );
  });

  it('点击已结束记录加载并展示评分报告', async () => {
    renderPage();
    await waitFor(() => expect(fetchInterviewHistory).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole('button', { name: /is_finished01/ }));

    await waitFor(() => expect(fetchInterviewReport).toHaveBeenCalledWith('is_finished01'));
    expect(await screen.findByText(/未接入 LLM\/向量库/)).toBeInTheDocument();
    expect(screen.getByText('简述无刷电机的换相原理。')).toBeInTheDocument();
    expect(screen.getByText(/缺：PWM/)).toBeInTheDocument();
  });

  it('进行中的记录不发报告请求，只提示结束后可查看', async () => {
    renderPage();
    await waitFor(() => expect(fetchInterviewHistory).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole('button', { name: /is_pending01/ }));

    expect(screen.getByText(/该场面试仍在进行中（第 2 题）/)).toBeInTheDocument();
    expect(fetchInterviewReport).not.toHaveBeenCalled();
  });

  it('后端用户未就绪时不发起请求', async () => {
    useAppStore.setState({ userId: null });

    renderPage();

    expect(screen.getByText('后端用户尚未就绪，无法读取面试历史。')).toBeInTheDocument();
    expect(fetchInterviewHistory).not.toHaveBeenCalled();
    expect(fetchInterviewStats).not.toHaveBeenCalled();
  });

  it('加载失败时展示错误提示', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(fetchInterviewStats).mockRejectedValueOnce(new Error('500'));

    renderPage();

    expect(await screen.findByText(/面试历史加载失败/)).toBeInTheDocument();
  });

  it('多场评分时绘制走势折线并展示最近一次分数', async () => {
    vi.mocked(fetchInterviewStats).mockResolvedValue(
      stats({
        latest: {
          session_id: 'is_finished02',
          score: 80,
          grade: '良好',
          finished_at: '2026-10-25T00:10:00Z',
        },
        trend: [
          {
            session_id: 'is_finished01',
            score: 68,
            grade: '合格',
            finished_at: '2026-10-24T00:10:00Z',
          },
          {
            session_id: 'is_finished02',
            score: 80,
            grade: '良好',
            finished_at: '2026-10-25T00:10:00Z',
          },
        ],
      }),
    );

    const { container } = renderPage();
    await waitFor(() => expect(fetchInterviewStats).toHaveBeenCalledWith('u_test'));

    expect(await screen.findByText(/最近一次：80 分 · 良好/)).toBeInTheDocument();
    expect(container.querySelector('polyline')).not.toBeNull();
    expect(screen.getByText('80 分')).toBeInTheDocument();
    expect(screen.getAllByText('68 分').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('img', { name: '面试总分走势' }).length).toBe(1);
  });

  it('评分报告加载失败时提示可重试', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(fetchInterviewReport).mockRejectedValueOnce(new Error('500'));

    renderPage();
    await waitFor(() => expect(fetchInterviewHistory).toHaveBeenCalled());

    fireEvent.click(await screen.findByRole('button', { name: /is_finished01/ }));

    expect(
      await screen.findByText('评分报告加载失败，可稍后重试。'),
    ).toBeInTheDocument();
  });

  it('已中止的记录也会加载报告，并展示跳过题目', async () => {
    vi.mocked(fetchInterviewHistory).mockResolvedValue([abortedItem]);
    vi.mocked(fetchInterviewReport).mockResolvedValueOnce(
      report({
        status: 'ABORTED',
        totalScore: 60,
        grade: '待提升',
        skippedCount: 1,
        skippedQuestions: [
          {
            questionId: 'iq_203',
            question: '飞控串口连不上地面站，你会按什么顺序排查？',
            skipReason: 'TIMEOUT',
            skippedAt: '2026-10-26T00:08:00Z',
          },
        ],
      }),
    );

    renderPage();
    await waitFor(() => expect(fetchInterviewHistory).toHaveBeenCalled());
    await waitFor(() => expect(screen.getAllByText(/跳过 1 题/).length).toBeGreaterThan(0));

    fireEvent.click(await screen.findByRole('button', { name: /is_aborted01/ }));

    await waitFor(() => expect(fetchInterviewReport).toHaveBeenCalledWith('is_aborted01'));
    expect((await screen.findAllByText(/本场面试已中止/)).length).toBeGreaterThan(0);
    expect(screen.getByText('已跳过 1 题（不计分）')).toBeInTheDocument();
    expect(screen.getByText('超时自动跳过')).toBeInTheDocument();
    expect(
      screen.getByText('飞控串口连不上地面站，你会按什么顺序排查？'),
    ).toBeInTheDocument();
  });
});
