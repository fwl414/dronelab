import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JOB_ROLES,
  abortInterviewSession,
  fetchInterviewReport,
  fetchInterviewSession,
  fetchInterviewSessions,
  finishInterviewSession,
  skipInterviewQuestion,
  startInterviewSession,
  streamInterviewAnswer,
  submitInterviewAnswer,
  type InterviewReport,
  type InterviewSession,
} from './interview';

const API = 'http://127.0.0.1:8000';

const jsonResponse = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

/** 构造只含一段 SSE 文本的流式响应 */
const sseResponse = (frames: string, status = 200): Response => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(frames));
      controller.close();
    },
  });
  return { ok: status >= 200 && status < 300, status, body } as unknown as Response;
};

const apiSession = (overrides: Partial<InterviewSession> = {}): InterviewSession => ({
  id: 'is_abc12345',
  user_id: 'u_1',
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

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startInterviewSession', () => {
  it('按后端契约提交 user_id / job_role / question_count', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiSession(), 201));

    const session = await startInterviewSession('u_1', 'FLIGHT_CONTROL_ENGINEER', 3);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/interview/sessions`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      user_id: 'u_1',
      job_role: 'FLIGHT_CONTROL_ENGINEER',
      question_count: 3,
    });
    expect(session.next_question?.id).toBe('iq_201');
  });

  it('题库为空（409）时抛出后端 detail', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: '题库中暂无 job_role=UNKNOWN 的题目' }, 409),
    );

    await expect(startInterviewSession('u_1', 'UNKNOWN', 3)).rejects.toThrow(
      '题库中暂无 job_role=UNKNOWN 的题目',
    );
  });
});

describe('fetchInterviewSessions', () => {
  it('按 user_id 查询历史会话', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([apiSession()]));

    const sessions = await fetchInterviewSessions('u_1');

    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/api/interview/sessions?user_id=u_1`);
    expect(sessions).toHaveLength(1);
    expect(sessions[0].status).toBe('IN_PROGRESS');
  });
});

describe('fetchInterviewSession', () => {
  it('按 id 取单个会话', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiSession({ turn_index: 1 })));

    const session = await fetchInterviewSession('is_abc12345');

    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/api/interview/sessions/is_abc12345`);
    expect(session.turn_index).toBe(1);
  });

  it('会话不存在时抛错', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: '面试会话 is_x 不存在' }, 404));

    await expect(fetchInterviewSession('is_x')).rejects.toThrow('面试会话 is_x 不存在');
  });
});

describe('submitInterviewAnswer', () => {
  it('提交回答并返回推进后的会话', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        apiSession({
          turn_index: 1,
          turns: [
            {
              question_id: 'iq_201',
              question: '简述无刷电机的换相原理。',
              answer: '六步换相……',
              score: 62,
              dimensions: { knowledge: 0.7, logic: 0.6, expression: 0.85, depth: 0.5 },
              follow_up: null,
              hits: ['换相'],
              misses: ['霍尔'],
              feedback: '已覆盖换相；还缺霍尔。',
              sources: [],
              evidence: [],
              low_evidence: false,
              follow_up_answers: [],
              pending: false,
              mode: 'rule',
            },
          ],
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

    const session = await submitInterviewAnswer('is_abc12345', '六步换相……');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/interview/sessions/is_abc12345/answer`);
    expect(JSON.parse(String(init.body))).toEqual({ answer: '六步换相……' });
    expect(session.turns[0].score).toBe(62);
    expect(session.turns[0].misses).toEqual(['霍尔']);
    expect(session.next_question?.id).toBe('iq_202');
  });
});

const apiReport = (overrides: Partial<InterviewReport> = {}): InterviewReport => ({
  sessionId: 'is_abc12345',
  jobRole: 'FLIGHT_CONTROL_ENGINEER',
  status: 'FINISHED',
  totalScore: 64,
  grade: '合格',
  dimensions: { knowledge: 0.8, logic: 0.7, expression: 0.85, depth: 0.6 },
  perQuestion: [],
  weakNodes: [],
  recommendations: [],
  degraded: true,
  scoringMode: 'rule',
  ragMode: 'lexical',
  lowEvidenceCount: 0,
  scoringNote: '规则评分，上限 70 分。',
  finishedAt: '2026-10-24T00:10:00Z',
  skippedCount: 0,
  skippedQuestions: [],
  ...overrides,
});

describe('fetchInterviewReport', () => {
  it('按会话 id 取结构化报告', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiReport()));

    const report = await fetchInterviewReport('is_abc12345');

    expect(fetchMock.mock.calls[0][0]).toBe(
      `${API}/api/interview/sessions/is_abc12345/report`,
    );
    expect(report.totalScore).toBe(64);
    expect(report.degraded).toBe(true);
  });
});

describe('finishInterviewSession', () => {
  it('提前结束会话并返回推进后的状态', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(apiSession({ status: 'FINISHED', finished_at: '2026-10-24T00:10:00Z' })),
    );

    const session = await finishInterviewSession('is_abc12345');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/interview/sessions/is_abc12345/finish`);
    expect(init.method).toBe('POST');
    expect(session.status).toBe('FINISHED');
  });
});

describe('JOB_ROLES', () => {
  it('与后端 seed 的岗位枚举一致', () => {
    expect(JOB_ROLES.map((role) => role.value)).toContain('FLIGHT_CONTROL_ENGINEER');
  });
});

describe('skipInterviewQuestion', () => {
  it('POST /skip 并返回推进后的会话', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiSession({ turn_index: 1 })));

    const session = await skipInterviewQuestion('is_abc12345');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/interview/sessions/is_abc12345/skip`);
    expect(init.method).toBe('POST');
    expect(session.turn_index).toBe(1);
  });
});

describe('abortInterviewSession', () => {
  it('POST /abort 并把状态置为 ABORTED', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        apiSession({ status: 'ABORTED', finished_at: '2026-10-24T00:05:00Z', next_question: null }),
      ),
    );

    const session = await abortInterviewSession('is_abc12345');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/interview/sessions/is_abc12345/abort`);
    expect(init.method).toBe('POST');
    expect(session.status).toBe('ABORTED');
  });
});

describe('streamInterviewAnswer', () => {
  it('按 start / evaluation / session 事件分发并聚合会话', async () => {
    const frames =
      'event: start\ndata: {"sessionId":"is_abc12345","turnIndex":0}\n\n' +
      'event: evaluation\ndata: {"turn":null,"turnIndex":1,"status":"IN_PROGRESS"}\n\n' +
      `event: session\ndata: ${JSON.stringify(apiSession({ turn_index: 1 }))}\n\n` +
      'event: done\ndata: {"ok":true}\n\n';
    fetchMock.mockResolvedValueOnce(sseResponse(frames));

    const onStart = vi.fn();
    const onEvaluation = vi.fn();
    const onSession = vi.fn();
    const result = await streamInterviewAnswer('is_abc12345', '六步换相……', {
      onStart,
      onEvaluation,
      onSession,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/interview/sessions/is_abc12345/answer/stream`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ answer: '六步换相……' });
    expect(onStart).toHaveBeenCalledWith({ sessionId: 'is_abc12345', turnIndex: 0 });
    expect(onEvaluation).toHaveBeenCalledWith({
      turn: null,
      turnIndex: 1,
      status: 'IN_PROGRESS',
    });
    expect(onSession).toHaveBeenCalledTimes(1);
    expect(result.session?.turn_index).toBe(1);
    expect(result.report).toBeNull();
  });

  it('结束会话时携带 report 事件', async () => {
    const frames =
      `event: session\ndata: ${JSON.stringify(apiSession({ status: 'FINISHED', turn_index: 2 }))}\n\n` +
      `event: report\ndata: ${JSON.stringify(apiReport({ totalScore: 66 }))}\n\n` +
      'event: done\ndata: {"ok":true}\n\n';
    fetchMock.mockResolvedValueOnce(sseResponse(frames));

    const onReport = vi.fn();
    const result = await streamInterviewAnswer('is_abc12345', '最后一题的回答', { onReport });

    expect(onReport).toHaveBeenCalledTimes(1);
    expect(result.session?.status).toBe('FINISHED');
    expect(result.report?.totalScore).toBe(66);
  });

  it('error 事件在流结束后抛出后端 detail', async () => {
    const frames =
      'event: error\ndata: {"status":409,"detail":"会话已中止，无法继续作答"}\n\n' +
      'event: done\ndata: {"ok":false}\n\n';
    fetchMock.mockResolvedValueOnce(sseResponse(frames));

    await expect(streamInterviewAnswer('is_abc12345', '六步换相……')).rejects.toThrow(
      '会话已中止，无法继续作答',
    );
  });

  it('HTTP 非 2xx 时直接抛出后端 detail', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: '面试会话已中止' }, 409));

    await expect(streamInterviewAnswer('is_abc12345', '六步换相……')).rejects.toThrow(
      '面试会话已中止',
    );
  });
});
