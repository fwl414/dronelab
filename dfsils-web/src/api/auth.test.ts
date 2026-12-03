import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type AuthApi = typeof import('./auth');

const API = 'http://127.0.0.1:8000';
const SESSION_KEY = 'dfsils.authSession';
const USER_ID_KEY = 'dfsils.userId';

const jsonResponse = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

const apiUser = (overrides: Record<string, unknown> = {}) => ({
  id: 'u_1',
  username: 'learner_abc',
  email: null,
  role: 'LEARNER',
  xp: 0,
  level: 1,
  ...overrides,
});

const apiAuth = (overrides: Record<string, unknown> = {}) => ({
  token: 'tok_1',
  expires_in: 259_200,
  device_key: 'dev_1',
  user: apiUser(),
  ...overrides,
});

const seedSession = (overrides: Record<string, unknown> = {}) => {
  localStorage.setItem(USER_ID_KEY, 'u_1');
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      token: 'tok_old',
      deviceKey: 'dev_old',
      expiresAt: Date.now() + 24 * 3600 * 1000,
      user: apiUser(),
      ...overrides,
    }),
  );
};

let api: AuthApi;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  api = await import('./auth');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ensureAuth', () => {
  it('首次使用本地学习者账号认领令牌', async () => {
    localStorage.setItem('dfsils.userId', 'u_1');
    fetchMock
      .mockResolvedValueOnce(jsonResponse(apiUser()))
      .mockResolvedValueOnce(jsonResponse(apiAuth(), 201));

    const session = await api.ensureAuth();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/api/users/u_1`);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(`${API}/api/auth/claim`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ user_id: 'u_1', username: 'learner_abc' });
    expect(session.token).toBe('tok_1');
    expect(session.deviceKey).toBe('dev_1');
    expect(api.getAuthToken()).toBe('tok_1');
    expect(api.getAuthUser()?.id).toBe('u_1');
  });

  it('本地会话未过期时直接复用，不发请求', async () => {
    seedSession();

    const session = await api.ensureAuth();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(session.token).toBe('tok_old');
  });

  it('会话临近过期且有设备凭证时换新令牌', async () => {
    seedSession({ expiresAt: Date.now() + 10_000 });
    fetchMock.mockResolvedValueOnce(jsonResponse(apiAuth({ token: 'tok_new' })));

    const session = await api.ensureAuth();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${API}/api/auth/token`);
    expect(JSON.parse(init.body as string)).toEqual({ user_id: 'u_1', device_key: 'dev_old' });
    expect(session.token).toBe('tok_new');
  });

  it('设备凭证失效（401）时退回认领流程', async () => {
    seedSession({ expiresAt: Date.now() - 1000 });
    localStorage.setItem('dfsils.userId', 'u_1');
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: '用户 ID 或设备密钥不正确' }, 401))
      .mockResolvedValueOnce(jsonResponse(apiUser()))
      .mockResolvedValueOnce(jsonResponse(apiAuth({ token: 'tok_claim' }), 201));

    const session = await api.ensureAuth();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(session.token).toBe('tok_claim');
  });

  it('StrictMode 并发调用只认领一次', async () => {
    localStorage.setItem('dfsils.userId', 'u_1');
    fetchMock.mockImplementation(async (input: string) =>
      String(input).includes('/api/auth/claim')
        ? jsonResponse(apiAuth(), 201)
        : jsonResponse(apiUser()),
    );

    const [first, second] = await Promise.all([api.ensureAuth(), api.ensureAuth()]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(first.token).toBe(second.token);
  });

  it('本地无学习者账号时给出明确提示', async () => {
    await expect(api.ensureAuth()).rejects.toThrow('学习者账号尚未就绪');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('缓存会话属于旧学习者时不能复用，按当前账号重新认领', async () => {
    seedSession();
    localStorage.setItem(USER_ID_KEY, 'u_2');
    fetchMock
      .mockResolvedValueOnce(jsonResponse(apiUser({ id: 'u_2' })))
      .mockResolvedValueOnce(jsonResponse(apiAuth({ user: apiUser({ id: 'u_2' }) }), 201));

    expect(api.getStoredAuth()).toBeNull();
    const session = await api.ensureAuth();

    expect(session.user.id).toBe('u_2');
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(`${API}/api/auth/claim`);
    expect(JSON.parse(init.body as string)).toEqual({ user_id: 'u_2', username: 'learner_abc' });
  });

  it('请求期间切换学习者时，旧响应不会写回会话缓存', async () => {
    localStorage.setItem(USER_ID_KEY, 'u_1');
    let resolveAuth!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => {
      resolveAuth = resolve;
    }));

    const pending = api.ensureAuth();
    localStorage.setItem(USER_ID_KEY, 'u_2');
    resolveAuth(jsonResponse(apiAuth(), 201));

    await expect(pending).rejects.toThrow('学习者账号已变化');
    expect(api.getStoredAuth()).toBeNull();
  });
});

describe('authRequest', () => {
  it('遇到 401 自动换令牌并重试一次', async () => {
    seedSession();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: '令牌已过期' }, 401))
      .mockResolvedValueOnce(jsonResponse(apiAuth({ token: 'tok_new' })))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const data = await api.authRequest<{ ok: boolean }>('/api/community/entries/e_1/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selected_index: 1 }),
    });

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe(`${API}/api/auth/token`);
    const [retryUrl, retryInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect(retryUrl).toBe(`${API}/api/community/entries/e_1/play`);
    expect((retryInit.headers as Record<string, string>).Authorization).toBe('Bearer tok_new');
  });

  it('频控 429 的 detail 原样透出给页面', async () => {
    seedSession();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: '今日发布次数已达上限，请明天再试' }, 429),
    );

    await expect(api.authRequest('/api/community/entries', { method: 'POST' })).rejects.toThrow(
      '今日发布次数已达上限，请明天再试',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('会话存取', () => {
  it('损坏的会话记录视为未登录', () => {
    localStorage.setItem(SESSION_KEY, '{"token": 1}');

    expect(api.getStoredAuth()).toBeNull();
    expect(api.getAuthToken()).toBeNull();
  });

  it('clearAuth 后不再返回令牌', () => {
    seedSession();

    api.clearAuth();

    expect(api.getAuthToken()).toBeNull();
  });
});
