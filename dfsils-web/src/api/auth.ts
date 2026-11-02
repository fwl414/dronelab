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

const storeSession = (data: ApiAuth, fallbackDeviceKey: string | null = null): AuthSession => {
  const session: AuthSession = {
    token: data.token,
    deviceKey: data.device_key ?? fallbackDeviceKey,
    expiresAt: Date.now() + data.expires_in * 1000,
    user: parseAuthUser(data.user),
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
};

/** 读取本地会话；内容损坏或结构不符时视为未登录 */
export function getStoredAuth(): AuthSession | null {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof parsed.token !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      !parsed.user ||
      typeof parsed.user.id !== 'string'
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
  const data = await requestJson<ApiAuth>(
    `${API_BASE}/api/auth/claim`,
    jsonInit('POST', {
      ...(input.userId ? { user_id: input.userId } : {}),
      username: input.username,
      ...(input.email ? { email: input.email } : {}),
    }),
  );
  return storeSession(data);
}

/** 凭证换新令牌 */
export async function exchangeToken(userId: string, deviceKey: string): Promise<AuthSession> {
  const data = await requestJson<ApiAuth>(
    `${API_BASE}/api/auth/token`,
    jsonInit('POST', { user_id: userId, device_key: deviceKey }),
  );
  return storeSession(data, deviceKey);
}

const resolveIdentity = async (): Promise<{ userId: string; username: string }> => {
  const userId = localStorage.getItem(USER_ID_KEY);
  if (!userId) throw new Error('学习者账号尚未就绪，请等待页面初始化完成后重试');
  const profile = await fetchUser(userId);
  if (!profile) throw new Error('本地记录的学习者账号已失效，请刷新页面重新注册');
  return { userId: profile.id, username: profile.username };
};

const resolveSession = async (): Promise<AuthSession> => {
  const stored = getStoredAuth();
  if (stored && stored.expiresAt - Date.now() > EXPIRY_MARGIN_MS) return stored;

  if (stored?.deviceKey) {
    try {
      return await exchangeToken(stored.user.id, stored.deviceKey);
    } catch (error) {
      // 凭证被重置时退回认领流程；网络/服务端错误保持原样抛出
      if (!isApiError(error) || error.status !== 401) throw error;
    }
  }

  const identity = await resolveIdentity();
  return claimAccount({ userId: identity.userId, username: identity.username });
};

let pendingAuth: Promise<AuthSession> | null = null;

/** 取可用会话；并发调用共用一个 Promise，避免 StrictMode 重复认领 */
export function ensureAuth(): Promise<AuthSession> {
  const stored = getStoredAuth();
  if (stored && stored.expiresAt - Date.now() > EXPIRY_MARGIN_MS) return Promise.resolve(stored);

  if (!pendingAuth) {
    const task = resolveSession();
    pendingAuth = task;
    task
      .catch(() => undefined)
      .finally(() => {
        if (pendingAuth === task) pendingAuth = null;
      });
  }
  return pendingAuth;
}

/** 令牌被服务端判为无效时强制重新走一次凭证/认领流程 */
const refreshAfterUnauthorized = async (session: AuthSession): Promise<AuthSession> => {
  if (session.deviceKey) {
    try {
      return await exchangeToken(session.user.id, session.deviceKey);
    } catch (error) {
      if (!isApiError(error) || error.status !== 401) throw error;
    }
  }
  const identity = await resolveIdentity();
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
