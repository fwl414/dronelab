import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  abortInterviewSession,
  fetchInterviewReport,
  fetchInterviewSessions,
  finishInterviewSession,
  skipInterviewQuestion,
  startInterviewSession,
  streamInterviewAnswer,
} from '../api/interview';
import type { InterviewReport, InterviewSession, InterviewTurn } from '../api/interview';
import { useAppStore } from '../store/useAppStore';
import Interview from './Interview';

vi.mock('../api/interview', () => ({
  JOB_ROLES: [{ value: 'FLIGHT_CONTROL_ENGINEER', label: '飞控工程师' }],
  fetchInterviewSessions: vi.fn(),
  startInterviewSession: vi.fn(),
  streamInterviewAnswer: vi.fn(),
  skipInterviewQuestion: vi.fn(),
  abortInterviewSession: vi.fn(),
  finishInterviewSession: vi.fn(),
  fetchInterviewReport: vi.fn(),
}));

const turn = (overrides: Partial<InterviewTurn> = {}): InterviewTurn => ({
  question_id: 'iq_201',
  question: '简述无刷电机的换相原理。',
  answer: '六步换相……',
  score: 68,
  dimensions: { knowledge: 1, logic: 1, expression: 0.85, depth: 0.8 },
  follow_up: null,
  hits: ['霍尔', '换相'],
  misses: ['PWM'],
  feedback: '已覆盖霍尔、换相；还缺 PWM。',
  sources: ['https://docs.px4.io/main/en/'],
  evidence: [],
  low_evidence: false,
  follow_up_answers: [],
  pending: false,
  mode: 'rule',
  ...overrides,
});

const apiSession = (overrides: Partial<InterviewSession> = {}): InterviewSession => ({
  id: 'is_abc12345',
  user_id: 'u_test',
  job_role: 'FLIGHT_CONTROL_ENGINEER',
  status: 'IN_PROGRESS',
  question_ids: ['iq_201', 'iq_202'],
  turn_index: 0,
  turns: [],
  total_score: 0,
  created_at: '2026-10-24T00:00:00Z',
  finished_at: null,
  next_question: {
    id: 'iq_201',
    job_role: 'FLIGHT_CONTROL_ENGINEER',
    difficulty: 2,
    question: '简述无刷电机的换相原理。',
    reference_answer: null,
  },
  pending_follow_up: null,
  ...overrides,
});

const finishedSession = () =>
  apiSession({
    status: 'FINISHED',
    turn_index: 2,
    total_score: 68,
    finished_at: '2026-10-24T00:10:00Z',
    next_question: null,
    turns: [
      turn(),
      turn({
        question_id: 'iq_202',
        question: '飞控串口连不上地面站，你会按什么顺序排查？',
        answer: '先查线，再看波特率……',
        score: 68,
        hits: ['交叉'],
        misses: ['波特率'],
      }),
    ],
  });

const report = (overrides: Partial<InterviewReport> = {}): InterviewReport => ({
  sessionId: 'is_abc12345',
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
      hits: ['霍尔', '换相'],
      misses: ['PWM'],
      feedback: '已覆盖霍尔、换相；还缺 PWM。',
      sources: ['https://docs.px4.io/main/en/'],
      evidence: [],
      lowEvidence: false,
      followUpAnswers: [],
      dimension: 'KNOWLEDGE',
    },
  ],
  weakNodes: [
    { nodeId: 'motor_01', title: '无刷电机', category: 'HARDWARE', score: 58 },
  ],
  recommendations: ['复习「无刷电机」，并完成 3 道相关随堂题'],
  degraded: true,
  scoringMode: 'rule',
  ragMode: 'lexical',
  lowEvidenceCount: 0,
  scoringNote: '未接入 LLM/向量库，本次为规则评分 + 本地词法检索：关键词命中率 × 100，封顶 70 分。',
  finishedAt: '2026-10-24T00:10:00Z',
  skippedCount: 0,
  skippedQuestions: [],
  ...overrides,
});

/** SSE 客户端返回的聚合结果 */
const streamed = (session: InterviewSession, report: InterviewReport | null = null) => ({
  session,
  report,
});

beforeEach(() => {
  useAppStore.setState({ userId: 'u_test' });
  vi.mocked(fetchInterviewSessions).mockReset().mockResolvedValue([]);
  vi.mocked(startInterviewSession).mockReset().mockResolvedValue(apiSession());
  vi.mocked(streamInterviewAnswer).mockReset();
  vi.mocked(skipInterviewQuestion).mockReset();
  vi.mocked(abortInterviewSession).mockReset();
  vi.mocked(finishInterviewSession).mockReset();
  vi.mocked(fetchInterviewReport).mockReset().mockResolvedValue(report());
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <Interview />
    </MemoryRouter>,
  );

describe('求职中心', () => {
  it('未取得后端用户时提示无法开始，且不发请求', async () => {
    useAppStore.setState({ userId: null });
    renderPage();

    expect(screen.getByText(/后端用户尚未就绪/)).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    expect(startInterviewSession).not.toHaveBeenCalled();
  });

  it('开始面试后展示第一题，提交回答进入下一题并展示规则评分', async () => {
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    expect(startInterviewSession).toHaveBeenCalledWith('u_test', 'FLIGHT_CONTROL_ENGINEER', 3);
    expect(screen.getByText('简述无刷电机的换相原理。')).toBeInTheDocument();
    expect(screen.getByText('第 1 / 2 题')).toBeInTheDocument();

    vi.mocked(streamInterviewAnswer).mockResolvedValueOnce(
      streamed(
        apiSession({
          turn_index: 1,
          turns: [turn()],
          next_question: {
            id: 'iq_202',
            job_role: 'FLIGHT_CONTROL_ENGINEER',
            difficulty: 3,
            question: '飞控串口连不上地面站，你会按什么顺序排查？',
            reference_answer: null,
          },
        }),
      ),
    );

    fireEvent.change(screen.getByPlaceholderText(/按「原理/), {
      target: { value: '六步换相……' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /提交回答/ }));
    });

    expect(streamInterviewAnswer).toHaveBeenCalledWith(
      'is_abc12345',
      '六步换相……',
      expect.any(Object),
    );
    expect(
      screen.getByText('飞控串口连不上地面站，你会按什么顺序排查？'),
    ).toBeInTheDocument();
    expect(screen.getByText('第 2 / 2 题')).toBeInTheDocument();
    expect(screen.getByText('68 / 70')).toBeInTheDocument();
  });

  it('回答缺关键词时展示追问，按钮切换为提交追问', async () => {
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    vi.mocked(streamInterviewAnswer).mockResolvedValueOnce(
      streamed(
        apiSession({
          turn_index: 0,
          pending_follow_up: '取消霍尔传感器后靠什么判断转子位置？',
          turns: [turn({ pending: true, follow_up: '取消霍尔传感器后靠什么判断转子位置？' })],
        }),
      ),
    );

    fireEvent.change(screen.getByPlaceholderText(/按「原理/), { target: { value: '只知道换相' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /提交回答/ }));
    });

    expect(
      screen.getByText('取消霍尔传感器后靠什么判断转子位置？'),
    ).toBeInTheDocument();
    expect(screen.getByText('追问 · 回答后本题才计分')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /提交追问/ })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/针对追问补充说明/)).toBeInTheDocument();
    expect(screen.getByText('当前评分（待追问） · 规则评分')).toBeInTheDocument();
  });

  it('结束后展示评分报告、维度与待巩固知识点', async () => {
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    vi.mocked(streamInterviewAnswer).mockResolvedValueOnce(
      streamed(finishedSession(), report()),
    );
    fireEvent.change(screen.getByPlaceholderText(/按「原理/), { target: { value: '最后一题的回答' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /提交回答/ }));
    });

    await waitFor(() => expect(fetchInterviewReport).toHaveBeenCalledWith('is_abc12345'));
    expect(screen.getByText('本场面试已结束')).toBeInTheDocument();
    expect((await screen.findAllByText('68')).length).toBeGreaterThan(0);
    expect(screen.getByText('合格')).toBeInTheDocument();
    expect(screen.getByText('规则评分')).toBeInTheDocument();
    expect(screen.getByText('知识准确')).toBeInTheDocument();
    expect(screen.getByText('78%')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /无刷电机 · 58 分/ })).toHaveAttribute(
      'href',
      '/route/hardware',
    );
    expect(screen.getByText(/复习「无刷电机」/)).toBeInTheDocument();
  });

  it('报告里的知识库依据展示章节与字符定位', async () => {
    const baseQuestion = report().perQuestion[0];
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    const evidenceReport = report({
      perQuestion: [
        {
          ...baseQuestion,
          evidence: [
            {
              node_id: 'kn_motor',
              node_key: 'hardware/motor/esc',
              title: '无刷电机与电调',
              category: 'HARDWARE',
              difficulty: 3,
              source_url: 'https://docs.px4.io/main/en/',
              snippet: '电调按顺序切换三相电流完成换相。',
              chunk_id: 'ck_motor',
              section: '换相',
              offset_start: 120,
              offset_end: 350,
              quote: '电调按顺序切换三相电流。',
              score: 0.62,
            },
          ],
        },
      ],
    });
    vi.mocked(fetchInterviewReport).mockResolvedValueOnce(evidenceReport);
    vi.mocked(streamInterviewAnswer).mockResolvedValueOnce(streamed(finishedSession()));
    fireEvent.change(screen.getByPlaceholderText(/按「原理/), { target: { value: '最后一题的回答' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /提交回答/ }));
    });

    await waitFor(() => expect(fetchInterviewReport).toHaveBeenCalledWith('is_abc12345'));
    expect(screen.getByText('§ 换相')).toBeInTheDocument();
    expect(screen.getByText(/字符 120/)).toBeInTheDocument();
  });

  it('可以提前结束面试并生成报告', async () => {
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    vi.mocked(finishInterviewSession).mockResolvedValueOnce(
      apiSession({ status: 'FINISHED', finished_at: '2026-10-24T00:05:00Z', next_question: null }),
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /结束面试/ }));
    });

    expect(finishInterviewSession).toHaveBeenCalledWith('is_abc12345');
    expect(await screen.findByText('本场面试已结束')).toBeInTheDocument();
    expect(fetchInterviewReport).toHaveBeenCalledWith('is_abc12345');
  });

  it('报告接口失败时保留提示，不打断页面', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(fetchInterviewReport).mockRejectedValueOnce(new Error('500'));
    vi.mocked(fetchInterviewSessions).mockResolvedValue([finishedSession()]);

    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByText('已结束'));
    });

    expect(await screen.findByText(/评分报告加载失败/)).toBeInTheDocument();
    expect(screen.getByText('本场面试已结束')).toBeInTheDocument();
  });

  it('创建会话失败时展示后端错误信息', async () => {
    vi.mocked(startInterviewSession).mockRejectedValueOnce(new Error('题库中暂无题目'));
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    expect(screen.getByText('题库中暂无题目')).toBeInTheDocument();
  });

  it('历史会话点击后加载该会话内容', async () => {
    vi.mocked(fetchInterviewSessions).mockResolvedValue([finishedSession()]);
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByText('已结束'));
    });

    expect(screen.getByText('本场面试已结束')).toBeInTheDocument();
    expect(fetchInterviewReport).toHaveBeenCalledWith('is_abc12345');
  });

  it('跳过本题后进入下一题，并提示上一题不计分', async () => {
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    vi.mocked(skipInterviewQuestion).mockResolvedValueOnce(
      apiSession({
        turn_index: 1,
        turns: [
          turn({
            answer: '',
            score: null,
            dimensions: null,
            feedback: null,
            hits: [],
            misses: [],
            sources: [],
            status: 'SKIPPED',
            skip_reason: 'MANUAL',
            skipped_at: '2026-10-24T00:03:00Z',
          }),
        ],
        next_question: {
          id: 'iq_202',
          job_role: 'FLIGHT_CONTROL_ENGINEER',
          difficulty: 3,
          question: '飞控串口连不上地面站，你会按什么顺序排查？',
          reference_answer: null,
        },
      }),
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /跳过本题/ }));
    });

    expect(skipInterviewQuestion).toHaveBeenCalledWith('is_abc12345');
    expect(screen.getByText(/上一题已跳过（手动跳过），不计分/)).toBeInTheDocument();
    expect(
      screen.getByText('飞控串口连不上地面站，你会按什么顺序排查？'),
    ).toBeInTheDocument();
    expect(screen.getByText('第 2 / 2 题')).toBeInTheDocument();
  });

  it('中止面试后展示已中止，并仍加载评分报告', async () => {
    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /开始面试/ }));
    });

    vi.mocked(abortInterviewSession).mockResolvedValueOnce(
      apiSession({
        status: 'ABORTED',
        turn_index: 1,
        turns: [turn()],
        total_score: 68,
        finished_at: '2026-10-24T00:05:00Z',
        next_question: null,
      }),
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /中止面试/ }));
    });

    expect(abortInterviewSession).toHaveBeenCalledWith('is_abc12345');
    expect(screen.getByText('本场面试已中止')).toBeInTheDocument();
    expect(screen.getByText(/已作答题目仍计入报告/)).toBeInTheDocument();
    expect(fetchInterviewReport).toHaveBeenCalledWith('is_abc12345');
  });

  it('报告展示跳过题目与跳过原因', async () => {
    const aborted = apiSession({
      status: 'ABORTED',
      turn_index: 2,
      turns: [turn()],
      total_score: 68,
      finished_at: '2026-10-24T00:05:00Z',
      next_question: null,
    });
    vi.mocked(fetchInterviewSessions).mockResolvedValue([aborted]);
    vi.mocked(fetchInterviewReport).mockResolvedValueOnce(
      report({
        status: 'ABORTED',
        skippedCount: 1,
        skippedQuestions: [
          {
            questionId: 'iq_202',
            question: '飞控串口连不上地面站，你会按什么顺序排查？',
            skipReason: 'MANUAL',
            skippedAt: '2026-10-24T00:05:00Z',
          },
        ],
      }),
    );

    renderPage();
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByText('已中止'));
    });

    expect(await screen.findByText('已跳过 1 题（不计分）')).toBeInTheDocument();
    expect(screen.getByText('手动跳过')).toBeInTheDocument();
    expect(
      screen.getByText('飞控串口连不上地面站，你会按什么顺序排查？'),
    ).toBeInTheDocument();
  });
});
