import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ShowcaseApi = typeof import('./showcase');

const SESSION_KEY = 'dfsils.authSession';

const jsonResponse = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const apiArena = (overrides: Record<string, unknown> = {}) => ({
  id: 'ar_1',
  title: '动力方案对比',
  description: '6S 还是 4S？',
  category: 'HARDWARE',
  option_a_title: '6S 5000mAh',
  option_a_detail: '电流低',
  option_b_title: '4S 8000mAh',
  option_b_detail: '容量大',
  vote_a: 3,
  vote_b: 1,
  voted_side: 'A',
  status: 'OPEN',
  created_at: '2026-11-17T08:00:00Z',
  ...overrides,
});

let api: ShowcaseApi;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  api = await import('./showcase');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchArenas', () => {
  it('带令牌读取并映射投票状态', async () => {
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
    fetchMock.mockResolvedValueOnce(jsonResponse([apiArena()]));

    const arenas = await api.fetchArenas();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit | undefined];
    expect(url).toBe('http://127.0.0.1:8000/api/showcase/arenas');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok_1');
    expect(arenas[0]).toMatchObject({
      optionATitle: '6S 5000mAh',
      voteB: 1,
      votedSide: 'A',
    });
  });
});

describe('fetchCrashRecords', () => {
  it('按原因与损坏等级拼查询串，并映射损失金额', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse([
        {
          id: 'crash_1',
          author_id: 'u_1',
          author_name: 'learner_abc',
          title: '姿态失控撞地',
          aircraft: 'F450',
          cause_tag: 'ATTITUDE',
          damage_level: 3,
          loss_amount: 860,
          description: '换桨后未检查转向。',
          lesson: '换桨后做转向检查。',
          log_name: 'roll.jsonl',
          log_ref: null,
          created_at: '2026-11-17T08:00:00Z',
        },
      ]),
    );

    const records = await api.fetchCrashRecords({ causeTag: 'ATTITUDE', damageLevel: 3 });

    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toContain('cause_tag=ATTITUDE');
    expect(url).toContain('damage_level=3');
    expect(records[0]).toMatchObject({
      causeTag: 'ATTITUDE',
      damageLevel: 3,
      lossAmount: 860,
      logName: 'roll.jsonl',
    });
  });
});

describe('voteArena', () => {
  it('提交单侧投票并返回最新票数', async () => {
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
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ match_id: 'ar_1', side: 'B', vote_a: 3, vote_b: 2 }),
    );

    const result = await api.voteArena('ar_1', 'B');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:8000/api/showcase/arenas/ar_1/vote');
    expect(JSON.parse(String(init.body))).toEqual({ side: 'B' });
    expect(result).toEqual({ matchId: 'ar_1', side: 'B', voteA: 3, voteB: 2 });
  });
});
