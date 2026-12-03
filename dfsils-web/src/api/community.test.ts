import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type CommunityApi = typeof import('./community');

const API = 'http://127.0.0.1:8000';
const SESSION_KEY = 'dfsils.authSession';

const jsonResponse = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const apiEntry = (overrides: Record<string, unknown> = {}) => ({
  id: 'e_1',
  author_id: 'u_1',
  author_name: 'learner_abc',
  title: '电调信号线该接在哪',
  category: 'HARDWARE',
  difficulty: 2,
  question: '电调信号线接到飞控的哪类输出？',
  options: ['PWM/M4 输出', '电源输入', 'GPS 接口'],
  status: 'PUBLISHED',
  review_note: null,
  play_count: 3,
  correct_count: 2,
  like_count: 1,
  created_at: '2026-10-26T08:00:00Z',
  published_at: '2026-10-26T09:00:00Z',
  ...overrides,
});

let api: CommunityApi;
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
  api = await import('./community');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchEntries', () => {
  it('按分类与难度拼查询串，snake_case 转 camelCase 且不带令牌', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([apiEntry()]));

    const entries = await api.fetchEntries({ category: 'HARDWARE', difficulty: 2, limit: 10 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit | undefined];
    expect(url).toBe(`${API}/api/community/entries?category=HARDWARE&difficulty=2&limit=10`);
    expect((init?.headers as Record<string, string> | undefined)?.Authorization).toBeUndefined();
    expect(entries[0]).toMatchObject({
      id: 'e_1',
      authorId: 'u_1',
      authorName: 'learner_abc',
      playCount: 3,
      correctCount: 2,
      likeCount: 1,
      publishedAt: '2026-10-26T09:00:00Z',
    });
  });

  it('无筛选条件时不拼问号', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([]));

    await api.fetchEntries();

    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/api/community/entries`);
  });
});

describe('写操作', () => {
  it('发布题目提交 snake_case 载荷并带令牌', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiEntry({ status: 'PENDING' }), 201));

    const entry = await api.createEntry({
      title: '  电调信号线该接在哪  ',
      category: 'HARDWARE',
      difficulty: 2,
      question: '  电调信号线接到飞控的哪类输出？ ',
      options: [' PWM/M4 输出 ', '电源输入', 'GPS 接口'],
      answerIndex: 0,
      explanation: '  ',
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/community/entries`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok_1');
    expect(JSON.parse(init.body as string)).toEqual({
      title: '电调信号线该接在哪',
      category: 'HARDWARE',
      difficulty: 2,
      question: '电调信号线接到飞控的哪类输出？',
      options: ['PWM/M4 输出', '电源输入', 'GPS 接口'],
      answer_index: 0,
      explanation: null,
    });
    expect(entry.status).toBe('PENDING');
  });

  it('作答结果带回答案与获得经验', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        entry_id: 'e_1',
        selected_index: 0,
        answer_index: 0,
        correct: true,
        explanation: '信号线接 PWM 输出。',
        xp_awarded: 10,
        already_credited: false,
        play_count: 4,
      }),
    );

    const result = await api.playEntry('e_1', 0);

    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/api/community/entries/e_1/play`);
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toEqual({
      selected_index: 0,
    });
    expect(result).toEqual({
      entryId: 'e_1',
      selectedIndex: 0,
      answerIndex: 0,
      correct: true,
      explanation: '信号线接 PWM 输出。',
      xpAwarded: 10,
      alreadyCredited: false,
      playCount: 4,
    });
  });

  it('频控 429 时抛出后端原文', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: '作答过于频繁，请稍后再试' }, 429));

    await expect(api.playEntry('e_1', 1)).rejects.toThrow('作答过于频繁，请稍后再试');
  });

  it('管理员审核队列保留答案与解析', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse([{ ...apiEntry({ status: 'PENDING' }), answer_index: 0, explanation: '讲解' }]),
    );

    const queue = await api.fetchReviewQueue();

    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/api/community/review/queue`);
    expect(queue[0].answerIndex).toBe(0);
    expect(queue[0].explanation).toBe('讲解');
  });
});

describe('排行榜', () => {
  it('公开读取并映射字段', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse([{ user_id: 'u_2', username: 'learner_def', correct_count: 7, xp: 120 }]),
    );

    const rows = await api.fetchLeaderboard(5);

    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/api/community/leaderboard?limit=5`);
    expect(rows).toEqual([{ userId: 'u_2', username: 'learner_def', correctCount: 7, xp: 120 }]);
  });
});
