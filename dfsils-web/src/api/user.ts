import { API_BASE } from './base';
import { apiFetch } from './http';

export const USER_ID_KEY = 'dfsils.userId';
/** 探索行为统一挂在这个逻辑会话下，便于按用户回放 */
const LAB_SESSION_ID = 'lab_explore';

export interface UserProfile {
  id: string;
  username: string;
  xp: number;
  level: number;
}

interface ApiUser extends UserProfile {
  email: string | null;
  role: string;
  created_at: string;
}

interface ApiActionLog {
  id: string;
  payload: { nodeId?: string };
}

const parseUser = (data: ApiUser): UserProfile => ({
  id: data.id,
  username: data.username,
  xp: data.xp,
  level: data.level,
});

export async function fetchUser(id: string): Promise<UserProfile | null> {
  const response = await apiFetch(`${API_BASE}/api/users/${encodeURIComponent(id)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GET /api/users/${id} failed: ${response.status}`);
  return parseUser((await response.json()) as ApiUser);
}

async function createUser(): Promise<UserProfile> {
  const username = `learner_${Math.random().toString(16).slice(2, 10)}`;
  const response = await apiFetch(`${API_BASE}/api/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });
  if (!response.ok) throw new Error(`POST /api/users failed: ${response.status}`);
  const user = parseUser((await response.json()) as ApiUser);
  localStorage.setItem(USER_ID_KEY, user.id);
  return user;
}

let pendingUser: Promise<UserProfile> | null = null;

async function resolveUser(): Promise<UserProfile> {
  const savedId = localStorage.getItem(USER_ID_KEY);
  if (savedId) {
    const existing = await fetchUser(savedId);
    if (existing) return existing;
  }
  return createUser();
}

/**
 * 取本地记住的用户；记录失效（库被重置）时重新注册。
 * StrictMode 会双调用 effect，这里共用同一个 Promise，避免建出两个用户。
 */
export function ensureUser(): Promise<UserProfile> {
  if (!pendingUser) {
    pendingUser = resolveUser().catch((error: unknown) => {
      pendingUser = null;
      throw error;
    });
  }
  return pendingUser;
}

export async function gainXp(userId: string, amount: number): Promise<UserProfile> {
  const response = await apiFetch(`${API_BASE}/api/users/${encodeURIComponent(userId)}/xp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount }),
  });
  if (!response.ok) throw new Error(`POST /api/users/${userId}/xp failed: ${response.status}`);
  return parseUser((await response.json()) as ApiUser);
}

/** 已发现部件 ID 集合，来自黑匣子里的 PART_DISCOVER 记录 */
export async function fetchDiscoveredPartIds(userId: string): Promise<string[]> {
  const params = new URLSearchParams({ user_id: userId, action_type: 'PART_DISCOVER' });
  const response = await apiFetch(`${API_BASE}/api/action-logs?${params.toString()}`);
  if (!response.ok) throw new Error(`GET /api/action-logs failed: ${response.status}`);
  const logs = (await response.json()) as ApiActionLog[];
  const ids = logs.map((log) => log.payload?.nodeId).filter((id): id is string => Boolean(id));
  return Array.from(new Set(ids));
}

export async function recordDiscovery(userId: string, nodeId: string): Promise<void> {
  const response = await apiFetch(`${API_BASE}/api/action-logs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      user_id: userId,
      session_id: LAB_SESSION_ID,
      action_type: 'PART_DISCOVER',
      payload: { nodeId },
    }),
  });
  if (!response.ok) throw new Error(`POST /api/action-logs failed: ${response.status}`);
}
