import { API_BASE } from './base';
import { isApiError, jsonInit, requestJson } from './http';
import { fetchUser, USER_ID_KEY } from './user';

/**
 * 轻量令牌层：沿用现有学习者用户，首次用 user_id + username 认领，
 * 之后用 device_key 换取新令牌。令牌放在 localStorage，刷新页面无需重新认领。
 */

const SESSION_KEY = 'dfsils.authSession';
/** 距过期不足 1 分钟就提前换令牌，避免请求途中失效 */
const EXPIRY_MARGIN_MS = 60_000;

export interface AuthUser {
  id: string;
  username: string;
  email: string | null;
  role: string;
  xp: number;
  level: number;
}

export interface AuthSession {
  token: string;
  deviceKey: string | null;
  expiresAt: number;
  user: AuthUser;
}

interface ApiAuthUser {
  id: string;
  username: string;
  email: string | null;
  role: string;
  xp: number;
  level: number;
}

interface ApiAuth {
  token: string;
  expires_in: number;
  device_key?: string | null;
  user: ApiAuthUser;
}

const parseAuthUser = (user: ApiAuthUser): AuthUser => ({
  id: user.id,
  username: user.username,
  email: user.email,
  role: user.role,
  xp: user.xp,
  level: user.level,
});

const currentUserId = (): string => {
  const userId = localStorage.getItem(USER_ID_KEY);
  if (!userId) throw new Error('学习者账号尚未就绪，请等待页面初始化完成后重试');
  return userId;
};

const assertCurrentIdentity = (userId: string): void => {
  if (currentUserId() !== userId) throw new Error('学习者账号已变化，请重试');
};

const storeSession = (
  data: ApiAuth,
  userId: string,
  fallbackDeviceKey: string | null = null,
): AuthSession => {
  // 请求期间可能切换/清空学习者身份，迟到的旧响应不能污染当前会话。
  assertCurrentIdentity(userId);
  if (data.user.id !== userId) throw new Error('会话与当前学习者账号不一致');
  const session: AuthSession = {
    token: data.token,
    deviceKey: data.device_key ?? fallbackDeviceKey,
    expiresAt: Date.now() + data.expires_in * 1000,
    user: parseAuthUser(data.user),
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
};

/** 仅复用当前学习者的本地会话；身份未就绪或内容损坏时视为未登录 */
export function getStoredAuth(): AuthSession | null {
  const userId = localStorage.getItem(USER_ID_KEY);
  const raw = localStorage.getItem(SESSION_KEY);
  if (!userId || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof parsed.token !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      !parsed.user ||
      parsed.user.id !== userId
    ) {
      return null;
    }
    return {
      token: parsed.token,
      deviceKey: typeof parsed.deviceKey === 'string' ? parsed.deviceKey : null,
      expiresAt: parsed.expiresAt,
      user: parsed.user as AuthUser,
    };
  } catch {
    return null;
  }
}

export function getAuthToken(): string | null {
  const session = getStoredAuth();
  return session && session.expiresAt > Date.now() ? session.token : null;
}

export function getAuthUser(): AuthUser | null {
  return getStoredAuth()?.user ?? null;
}

export function clearAuth(): void {
  localStorage.removeItem(SESSION_KEY);
}

/** 首次认领账号：绑定 App 已注册的学习者用户 */
export async function claimAccount(input: {
  userId?: string;
  username: string;
  email?: string;
}): Promise<AuthSession> {
  const userId = input.userId ?? currentUserId();
  assertCurrentIdentity(userId);
  const data = await requestJson<ApiAuth>(
    `${API_BASE}/api/auth/claim`,
    jsonInit('POST', {
      user_id: userId,
      username: input.username,
      ...(input.email ? { email: input.email } : {}),
    }),
  );
  return storeSession(data, userId);
}

/** 凭证换新令牌 */
export async function exchangeToken(userId: string, deviceKey: string): Promise<AuthSession> {
  assertCurrentIdentity(userId);
  const data = await requestJson<ApiAuth>(
    `${API_BASE}/api/auth/token`,
    jsonInit('POST', { user_id: userId, device_key: deviceKey }),
  );
  return storeSession(data, userId, deviceKey);
}

const resolveIdentity = async (userId: string): Promise<{ userId: string; username: string }> => {
  assertCurrentIdentity(userId);
  const profile = await fetchUser(userId);
  assertCurrentIdentity(userId);
  if (!profile) throw new Error('本地记录的学习者账号已失效，请刷新页面重新注册');
  if (profile.id !== userId) throw new Error('学习者账号信息不一致');
  return { userId, username: profile.username };
};

const resolveSession = async (userId: string): Promise<AuthSession> => {
  assertCurrentIdentity(userId);
  const stored = getStoredAuth();
  if (stored && stored.expiresAt - Date.now() > EXPIRY_MARGIN_MS) return stored;

  if (stored?.deviceKey) {
    try {
      return await exchangeToken(userId, stored.deviceKey);
    } catch (error) {
      // 凭证被重置时退回认领流程；网络/服务端错误保持原样抛出
      if (!isApiError(error) || error.status !== 401) throw error;
    }
  }

  const identity = await resolveIdentity(userId);
  return claimAccount({ userId: identity.userId, username: identity.username });
};

let pendingAuth: { userId: string; task: Promise<AuthSession> } | null = null;

/** 同一学习者的并发调用共用 Promise；身份变化后不能复用旧账号的在途请求 */
export function ensureAuth(): Promise<AuthSession> {
  let userId: string;
  try {
    userId = currentUserId();
  } catch (error) {
    return Promise.reject(error);
  }
  const stored = getStoredAuth();
  if (stored && stored.expiresAt - Date.now() > EXPIRY_MARGIN_MS) return Promise.resolve(stored);

  if (!pendingAuth || pendingAuth.userId !== userId) {
    const task = resolveSession(userId);
    pendingAuth = { userId, task };
    task
      .catch(() => undefined)
      .finally(() => {
        if (pendingAuth?.task === task) pendingAuth = null;
      });
  }
  return pendingAuth.task;
}

/** 令牌被服务端判为无效时强制重新走一次凭证/认领流程 */
const refreshAfterUnauthorized = async (session: AuthSession): Promise<AuthSession> => {
  assertCurrentIdentity(session.user.id);
  if (session.deviceKey) {
    try {
      return await exchangeToken(session.user.id, session.deviceKey);
    } catch (error) {
      if (!isApiError(error) || error.status !== 401) throw error;
    }
  }
  const identity = await resolveIdentity(session.user.id);
  return claimAccount({ userId: identity.userId, username: identity.username });
};

const withAuth = (init: RequestInit, token: string): RequestInit => ({
  ...init,
  headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
});

/**
 * 带令牌请求；遇到 401 自动换一次令牌后重试。
 * 其余错误（409/422/429）带着后端 detail 抛给页面展示。
 */
export async function authRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = await ensureAuth();
  assertCurrentIdentity(session.user.id);
  try {
    return await requestJson<T>(`${API_BASE}${path}`, withAuth(init, session.token));
  } catch (error) {
    if (isApiError(error) && error.status === 401) {
      const refreshed = await refreshAfterUnauthorized(session);
      return requestJson<T>(`${API_BASE}${path}`, withAuth(init, refreshed.token));
    }
    throw error;
  }
}

export const authJson = <T>(
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: unknown,
): Promise<T> => authRequest<T>(path, jsonInit(method, body));
