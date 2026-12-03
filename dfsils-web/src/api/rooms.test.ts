import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type RoomsApi = typeof import('./rooms');

const API = 'http://127.0.0.1:8000';
const WS = 'ws://127.0.0.1:8000';
const SESSION_KEY = 'dfsils.authSession';

const jsonResponse = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const apiRoom = (overrides: Record<string, unknown> = {}) => ({
  id: 'r_1',
  host_id: 'u_1',
  status: 'WAITING',
  question_source: 'MIXED',
  question_count: 5,
  seconds_per_question: 20,
  current_index: 0,
  remaining_ms: 0,
  participants: [
    { user_id: 'u_1', username: 'learner_abc', score: 0, correct_count: 0, total_ms: 0, connected: true },
  ],
  ranking: [],
  created_at: '2026-10-26T08:00:00Z',
  started_at: null,
  finished_at: null,
  ...overrides,
});

let api: RoomsApi;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  localStorage.setItem('dfsils.userId', 'u_1');
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      token: 'tok_1',
      deviceKey: 'dev_1',
      expiresAt: Date.now() + 24 * 3600 * 1000,
      user: { id: 'u_1', username: 'learner_abc', email: null, role: 'LEARNER', xp: 0, level: 1 },
    }),
  );
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  api = await import('./rooms');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseRoomSnapshot', () => {
  it('把 snake_case 快照转成 camelCase', () => {
    const snapshot = api.parseRoomSnapshot(
      apiRoom({
        remaining_ms: 12_500,
        ranking: [
          { rank: 1, user_id: 'u_2', username: 'learner_def', score: 180, correct_count: 2, total_ms: 8_000 },
        ],
      }),
    );

    expect(snapshot.hostId).toBe('u_1');
    expect(snapshot.questionSource).toBe('MIXED');
    expect(snapshot.remainingMs).toBe(12_500);
    expect(snapshot.participants[0]).toMatchObject({ userId: 'u_1', connected: true });
    expect(snapshot.ranking[0]).toMatchObject({ rank: 1, userId: 'u_2', totalMs: 8_000 });
    expect(snapshot.startedAt).toBeNull();
  });

  it('字段缺失时给出安全默认值', () => {
    const snapshot = api.parseRoomSnapshot(null);

    expect(snapshot.id).toBe('');
    expect(snapshot.remainingMs).toBe(0);
    expect(snapshot.participants).toEqual([]);
    expect(snapshot.ranking).toEqual([]);
  });
});

describe('parseRoomMessage', () => {
  it('解析题目推送并保留剩余毫秒', () => {
    const message = api.parseRoomMessage(
      JSON.stringify({
        type: 'question',
        index: 2,
        total: 5,
        seconds: 20,
        remaining_ms: 18_000,
        question: {
          ref: 'community:e_1',
          prompt: '电调信号线接到哪',
          options: ['PWM 输出', '电源输入'],
          category: 'HARDWARE',
          difficulty: 2,
          source: 'community',
        },
      }),
    );

    expect(message.type).toBe('question');
    if (message.type !== 'question') throw new Error('unexpected type');
    expect(message.index).toBe(2);
    expect(message.remainingMs).toBe(18_000);
    expect(message.question.prompt).toBe('电调信号线接到哪');
    expect(message.question.options).toEqual(['PWM 输出', '电源输入']);
  });

  it('解析重连题目中恢复的本人作答', () => {
    const message = api.parseRoomMessage(
      JSON.stringify({
        type: 'question',
        index: 0,
        total: 5,
        seconds: 20,
        remaining_ms: 12_000,
        question: {
          ref: 'community:e_1',
          prompt: '题',
          options: ['A', 'B'],
          category: 'HARDWARE',
          difficulty: 1,
          source: 'community',
        },
        your_answer: {
          index: 0,
          selected_index: 1,
          answer_index: 0,
          correct: false,
          gain: 0,
          score: 0,
        },
      }),
    );

    expect(message.type).toBe('question');
    if (message.type !== 'question') throw new Error('unexpected type');
    expect(message.yourAnswer).toEqual({
      index: 0,
      selectedIndex: 1,
      answerIndex: 0,
      correct: false,
      gain: 0,
      score: 0,
    });
  });

  it('解析作答结果', () => {
    const message = api.parseRoomMessage(
      JSON.stringify({
        type: 'answer_result',
        index: 1,
        selected_index: 0,
        answer_index: 0,
        correct: true,
        gain: 138,
        score: 138,
      }),
    );

    expect(message).toEqual({
      type: 'answer_result',
      index: 1,
      selectedIndex: 0,
      answerIndex: 0,
      correct: true,
      gain: 138,
      score: 138,
    });
  });

  it('解析结算排名', () => {
    const message = api.parseRoomMessage(
      JSON.stringify({
        type: 'finished',
        room: apiRoom({ status: 'FINISHED', finished_at: '2026-10-26T08:10:00Z' }),
        ranking: [
          { rank: 1, user_id: 'u_1', username: 'learner_abc', score: 260, correct_count: 3, total_ms: 9_000 },
        ],
      }),
    );

    expect(message.type).toBe('finished');
    if (message.type !== 'finished') throw new Error('unexpected type');
    expect(message.room.status).toBe('FINISHED');
    expect(message.room.finishedAt).toBe('2026-10-26T08:10:00Z');
    expect(message.ranking[0].score).toBe(260);
  });

  it('错误消息缺 detail 时给兜底文案', () => {
    expect(api.parseRoomMessage(JSON.stringify({ type: 'error' }))).toEqual({
      type: 'error',
      detail: '房间发生未知错误',
    });
  });

  it('非 JSON 与未知类型都归到 unknown', () => {
    expect(api.parseRoomMessage('not-json')).toEqual({ type: 'unknown', rawType: 'invalid-json' });
    expect(api.parseRoomMessage(JSON.stringify({ type: 'hello' }))).toEqual({
      type: 'unknown',
      rawType: 'hello',
    });
    expect(api.parseRoomMessage(JSON.stringify({ type: 'pong' }))).toEqual({ type: 'pong' });
  });
});

describe('roomSocketUrl', () => {
  it('http 转 ws 并把令牌放查询串', () => {
    expect(api.roomSocketUrl('r_1', 'tok_1')).toBe(`${WS}/api/rooms/r_1/ws?token=tok_1`);
  });
});

describe('REST 接口', () => {
  it('建房提交题目来源与题量配置', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiRoom(), 201));

    const room = await api.createRoom({
      entryIds: ['e_1', 'e_2'],
      includeBuiltin: true,
      questionCount: 8,
      secondsPerQuestion: 30,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/rooms`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok_1');
    expect(JSON.parse(init.body as string)).toEqual({
      entry_ids: ['e_1', 'e_2'],
      include_builtin: true,
      question_count: 8,
      seconds_per_question: 30,
    });
    expect(room.id).toBe('r_1');
  });

  it('房间快照公开读取不带令牌', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiRoom()));

    await api.fetchRoom('r_1');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit | undefined];
    expect(url).toBe(`${API}/api/rooms/r_1`);
    expect((init?.headers as Record<string, string> | undefined)?.Authorization).toBeUndefined();
  });

  it('开局走带令牌的 POST', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiRoom({ status: 'PLAYING' })));

    const room = await api.startRoom('r_1');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/rooms/r_1/start`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok_1');
    expect(room.status).toBe('PLAYING');
  });

  it('非房主开局时把 403 文案抛给页面', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: '只有房主可以开始对局' }, 403));

    await expect(api.startRoom('r_1')).rejects.toThrow('只有房主可以开始对局');
  });
});
