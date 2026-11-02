import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type UserApi = typeof import('./user');

const API = 'http://127.0.0.1:8000';

const jsonResponse = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const apiUser = (overrides: Record<string, unknown> = {}) => ({
  id: 'u_1',
  username: 'learner_abc',
  email: null,
  role: 'LEARNER',
  xp: 0,
  level: 1,
  created_at: '2026-10-24T00:00:00Z',
  ...overrides,
});

let api: UserApi;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  api = await import('./user');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ensureUser', () => {
  it('本地无记录时注册新用户并记住 id', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiUser(), 201));

    const user = await api.ensureUser();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/users`);
    expect(init.method).toBe('POST');
    expect(localStorage.getItem('dfsils.userId')).toBe('u_1');
    expect(user).toEqual({ id: 'u_1', username: 'learner_abc', xp: 0, level: 1 });
  });

  it('StrictMode 并发调用只注册一次', async () => {
    fetchMock.mockResolvedValue(jsonResponse(apiUser({ id: 'u_2' }), 201));

    const [first, second] = await Promise.all([api.ensureUser(), api.ensureUser()]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.id).toBe('u_2');
    expect(second.id).toBe('u_2');
  });

  it('本地 id 仍有效时直接复用，不重复注册', async () => {
    localStorage.setItem('dfsils.userId', 'u_old');
    fetchMock.mockResolvedValueOnce(jsonResponse(apiUser({ id: 'u_old', xp: 40, level: 1 })));

    const user = await api.ensureUser();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(user.xp).toBe(40);
  });

  it('本地 id 已失效（404）时重新注册', async () => {
    localStorage.setItem('dfsils.userId', 'u_gone');
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: 'not found' }, 404))
      .mockResolvedValueOnce(jsonResponse(apiUser({ id: 'u_new' }), 201));

    const user = await api.ensureUser();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(user.id).toBe('u_new');
    expect(localStorage.getItem('dfsils.userId')).toBe('u_new');
  });
});

describe('发现记录', () => {
  it('按用户+动作类型查询并去重 nodeId', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse([
        { id: 'l1', payload: { nodeId: 'motor_01' } },
        { id: 'l2', payload: { nodeId: 'motor_01' } },
        { id: 'l3', payload: { nodeId: 'fc_01' } },
        { id: 'l4', payload: {} },
      ]),
    );

    const ids = await api.fetchDiscoveredPartIds('u_5');

    expect(ids).toEqual(['motor_01', 'fc_01']);
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url.startsWith(`${API}/api/action-logs?`)).toBe(true);
    expect(url).toContain('user_id=u_5');
    expect(url).toContain('action_type=PART_DISCOVER');
  });

  it('写入 PART_DISCOVER 时带 nodeId 与逻辑会话', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'l9' }, 201));

    await api.recordDiscovery('u_5', 'gps_01');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/action-logs`);
    expect(JSON.parse(init.body as string)).toEqual({
      user_id: 'u_5',
      session_id: 'lab_explore',
      action_type: 'PART_DISCOVER',
      payload: { nodeId: 'gps_01' },
    });
  });
});

describe('gainXp', () => {
  it('提交增量并以服务端返回校准', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(apiUser({ id: 'u_5', xp: 15, level: 1 })));

    const user = await api.gainXp('u_5', 5);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/users/u_5/xp`);
    expect(JSON.parse(init.body as string)).toEqual({ amount: 5 });
    expect(user.xp).toBe(15);
  });

  it('接口失败时抛出，便于上层回退本地进度', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: 'boom' }, 500));

    await expect(api.gainXp('u_5', 5)).rejects.toThrow('POST /api/users/u_5/xp failed: 500');
  });
});
