import { API_BASE } from './base';
import { authJson, getAuthToken } from './auth';
import { requestJson } from './http';

/**
 * 方案广场 / 方案对决 / 事故复盘库接口封装。
 * 公开列表在本地有令牌时附带 Authorization，以便后端返回 liked / votedSide。
 */

export interface ShowcasePost {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  summary: string;
  content: string;
  category: string;
  tags: string[];
  likeCount: number;
  liked: boolean;
  createdAt: string;
}

export interface CreateShowcasePostInput {
  title: string;
  summary: string;
  content: string;
  category: string;
  tags: string[];
}

export interface ArenaMatch {
  id: string;
  title: string;
  description: string;
  category: string;
  optionATitle: string;
  optionADetail: string;
  optionBTitle: string;
  optionBDetail: string;
  voteA: number;
  voteB: number;
  votedSide: 'A' | 'B' | null;
  status: string;
  createdAt: string;
}

export interface ArenaVoteResult {
  matchId: string;
  side: 'A' | 'B';
  voteA: number;
  voteB: number;
}

export interface CrashRecord {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  aircraft: string;
  causeTag: string;
  damageLevel: number;
  lossAmount: number;
  description: string;
  lesson: string | null;
  logName: string | null;
  logRef: string | null;
  createdAt: string;
}

export interface CreateCrashRecordInput {
  title: string;
  aircraft: string;
  causeTag: string;
  damageLevel: number;
  lossAmount: number;
  description: string;
  lesson?: string;
  logName?: string;
}

export const SHOWCASE_CATEGORIES: { value: string; label: string }[] = [
  { value: 'GENERAL', label: '综合方案' },
  { value: 'HARDWARE', label: '硬件动力' },
  { value: 'CODE', label: '飞控调参' },
  { value: 'PROTOCOL', label: '链路通信' },
];

export const SHOWCASE_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  SHOWCASE_CATEGORIES.map((item) => [item.value, item.label]),
);

export const CRASH_CAUSES: { value: string; label: string }[] = [
  { value: 'POWER', label: '动力电池' },
  { value: 'ATTITUDE', label: '姿态控制' },
  { value: 'NAVIGATION', label: '导航定位' },
  { value: 'LINK', label: '链路通信' },
  { value: 'PARAM', label: '参数配置' },
  { value: 'STRUCTURE', label: '结构机械' },
  { value: 'OTHER', label: '其他原因' },
];

export const CRASH_CAUSE_LABELS: Record<string, string> = Object.fromEntries(
  CRASH_CAUSES.map((item) => [item.value, item.label]),
);

export const DAMAGE_LEVELS: { value: number; label: string; hint: string }[] = [
  { value: 1, label: '轻微', hint: '可现场修复' },
  { value: 2, label: '中度', hint: '需要更换零件' },
  { value: 3, label: '严重', hint: '机体结构受损' },
  { value: 4, label: '报废', hint: '整机不可修复' },
];

export const DAMAGE_LABELS: Record<number, string> = Object.fromEntries(
  DAMAGE_LEVELS.map((item) => [item.value, item.label]),
);

/** 有令牌就带上，令牌过期或未登录时退回匿名请求 */
const optionalGet = <T>(path: string): Promise<T> => {
  const token = getAuthToken();
  return requestJson<T>(
    `${API_BASE}${path}`,
    token ? { headers: { Authorization: `Bearer ${token}` } } : {},
  );
};

interface ApiShowcasePost {
  id: string;
  author_id: string;
  author_name: string;
  title: string;
  summary: string;
  content: string;
  category: string;
  tags: string[];
  like_count: number;
  liked: boolean;
  created_at: string;
}

interface ApiArenaMatch {
  id: string;
  title: string;
  description: string;
  category: string;
  option_a_title: string;
  option_a_detail: string;
  option_b_title: string;
  option_b_detail: string;
  vote_a: number;
  vote_b: number;
  voted_side: 'A' | 'B' | null;
  status: string;
  created_at: string;
}

interface ApiCrashRecord {
  id: string;
  author_id: string;
  author_name: string;
  title: string;
  aircraft: string;
  cause_tag: string;
  damage_level: number;
  loss_amount: number;
  description: string;
  lesson: string | null;
  log_name: string | null;
  log_ref: string | null;
  created_at: string;
}

const parsePost = (data: ApiShowcasePost): ShowcasePost => ({
  id: data.id,
  authorId: data.author_id,
  authorName: data.author_name,
  title: data.title,
  summary: data.summary,
  content: data.content,
  category: data.category,
  tags: data.tags,
  likeCount: data.like_count,
  liked: data.liked,
  createdAt: data.created_at,
});

const parseArena = (data: ApiArenaMatch): ArenaMatch => ({
  id: data.id,
  title: data.title,
  description: data.description,
  category: data.category,
  optionATitle: data.option_a_title,
  optionADetail: data.option_a_detail,
  optionBTitle: data.option_b_title,
  optionBDetail: data.option_b_detail,
  voteA: data.vote_a,
  voteB: data.vote_b,
  votedSide: data.voted_side,
  status: data.status,
  createdAt: data.created_at,
});

const parseCrash = (data: ApiCrashRecord): CrashRecord => ({
  id: data.id,
  authorId: data.author_id,
  authorName: data.author_name,
  title: data.title,
  aircraft: data.aircraft,
  causeTag: data.cause_tag,
  damageLevel: data.damage_level,
  lossAmount: data.loss_amount,
  description: data.description,
  lesson: data.lesson,
  logName: data.log_name,
  logRef: data.log_ref,
  createdAt: data.created_at,
});

export async function fetchShowcasePosts(params: {
  category?: string;
  tag?: string;
  limit?: number;
} = {}): Promise<ShowcasePost[]> {
  const query = new URLSearchParams();
  if (params.category) query.set('category', params.category);
  if (params.tag) query.set('tag', params.tag);
  if (params.limit) query.set('limit', String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const data = await optionalGet<ApiShowcasePost[]>(`/api/showcase/posts${suffix}`);
  return data.map(parsePost);
}

export async function createShowcasePost(
  input: CreateShowcasePostInput,
): Promise<ShowcasePost> {
  const data = await authJson<ApiShowcasePost>('/api/showcase/posts', 'POST', input);
  return parsePost(data);
}

export async function toggleShowcaseLike(
  postId: string,
): Promise<{ postId: string; liked: boolean; likeCount: number }> {
  const data = await authJson<{ post_id: string; liked: boolean; like_count: number }>(
    `/api/showcase/posts/${encodeURIComponent(postId)}/like`,
    'POST',
  );
  return { postId: data.post_id, liked: data.liked, likeCount: data.like_count };
}

export async function fetchArenas(): Promise<ArenaMatch[]> {
  const data = await optionalGet<ApiArenaMatch[]>('/api/showcase/arenas');
  return data.map(parseArena);
}

export async function voteArena(matchId: string, side: 'A' | 'B'): Promise<ArenaVoteResult> {
  const data = await authJson<{
    match_id: string;
    side: 'A' | 'B';
    vote_a: number;
    vote_b: number;
  }>(`/api/showcase/arenas/${encodeURIComponent(matchId)}/vote`, 'POST', { side });
  return {
    matchId: data.match_id,
    side: data.side,
    voteA: data.vote_a,
    voteB: data.vote_b,
  };
}

export async function fetchCrashRecords(params: {
  causeTag?: string;
  damageLevel?: number;
  limit?: number;
} = {}): Promise<CrashRecord[]> {
  const query = new URLSearchParams();
  if (params.causeTag) query.set('cause_tag', params.causeTag);
  if (params.damageLevel) query.set('damage_level', String(params.damageLevel));
  if (params.limit) query.set('limit', String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const data = await optionalGet<ApiCrashRecord[]>(`/api/showcase/crashes${suffix}`);
  return data.map(parseCrash);
}

export async function createCrashRecord(
  input: CreateCrashRecordInput,
): Promise<CrashRecord> {
  const data = await authJson<ApiCrashRecord>('/api/showcase/crashes', 'POST', {
    title: input.title.trim(),
    aircraft: input.aircraft.trim(),
    cause_tag: input.causeTag,
    damage_level: input.damageLevel,
    loss_amount: input.lossAmount,
    description: input.description.trim(),
    lesson: input.lesson?.trim() ? input.lesson.trim() : null,
    log_name: input.logName?.trim() ? input.logName.trim() : null,
  });
  return parseCrash(data);
}
