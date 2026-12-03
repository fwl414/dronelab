import { API_BASE } from './base';
import { authJson, authRequest } from './auth';
import { requestJson } from './http';

/**
 * 社区题目接口封装：公开浏览走无鉴权 fetch，发布/作答/点赞/举报/审核走令牌。
 * 公开列表不含正确答案，作答结果才带回 answer_index 与解析。
 */

export interface CommunityEntry {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  category: string;
  nodeKey?: string | null;
  difficulty: number;
  question: string;
  options: string[];
  status: string;
  reviewNote: string | null;
  playCount: number;
  correctCount: number;
  likeCount: number;
  createdAt: string;
  publishedAt: string | null;
}

/** 审核队列额外带回答案与解析 */
export interface AdminEntry extends CommunityEntry {
  answerIndex: number;
  explanation: string | null;
}

export interface PlayResult {
  entryId: string;
  selectedIndex: number;
  answerIndex: number;
  correct: boolean;
  explanation: string | null;
  xpAwarded: number;
  alreadyCredited: boolean;
  playCount: number;
}

export interface LikeResult {
  entryId: string;
  liked: boolean;
  likeCount: number;
}

export interface CommunityReport {
  id: string;
  entryId: string;
  entryTitle: string;
  reporterId: string;
  reason: string;
  detail: string | null;
  status: string;
  createdAt: string;
}

export interface LeaderboardRow {
  userId: string;
  username: string;
  correctCount: number;
  xp: number;
}

export interface CreateEntryInput {
  title: string;
  category: string;
  /** 可选：绑定的知识库节点 key */
  nodeKey?: string | null;
  difficulty: number;
  question: string;
  options: string[];
  answerIndex: number;
  explanation?: string | null;
}

interface ApiEntry {
  id: string;
  author_id: string;
  author_name: string;
  title: string;
  category: string;
  node_key: string | null;
  difficulty: number;
  question: string;
  options: string[];
  status: string;
  review_note: string | null;
  play_count: number;
  correct_count: number;
  like_count: number;
  created_at: string;
  published_at: string | null;
}

interface ApiAdminEntry extends ApiEntry {
  answer_index: number;
  explanation: string | null;
}

interface ApiPlayResult {
  entry_id: string;
  selected_index: number;
  answer_index: number;
  correct: boolean;
  explanation: string | null;
  xp_awarded: number;
  already_credited: boolean;
  play_count: number;
}

interface ApiLikeResult {
  entry_id: string;
  liked: boolean;
  like_count: number;
}

interface ApiReport {
  id: string;
  entry_id: string;
  entry_title: string;
  reporter_id: string;
  reason: string;
  detail: string | null;
  status: string;
  created_at: string;
}

interface ApiLeaderboardRow {
  user_id: string;
  username: string;
  correct_count: number;
  xp: number;
}

const parseEntry = (entry: ApiEntry): CommunityEntry => ({
  id: entry.id,
  authorId: entry.author_id,
  authorName: entry.author_name,
  title: entry.title,
  category: entry.category,
  nodeKey: entry.node_key ?? null,
  difficulty: entry.difficulty,
  question: entry.question,
  options: entry.options,
  status: entry.status,
  reviewNote: entry.review_note,
  playCount: entry.play_count,
  correctCount: entry.correct_count,
  likeCount: entry.like_count,
  createdAt: entry.created_at,
  publishedAt: entry.published_at,
});

const parseAdminEntry = (entry: ApiAdminEntry): AdminEntry => ({
  ...parseEntry(entry),
  answerIndex: entry.answer_index,
  explanation: entry.explanation,
});

const parsePlay = (result: ApiPlayResult): PlayResult => ({
  entryId: result.entry_id,
  selectedIndex: result.selected_index,
  answerIndex: result.answer_index,
  correct: result.correct,
  explanation: result.explanation,
  xpAwarded: result.xp_awarded,
  alreadyCredited: result.already_credited,
  playCount: result.play_count,
});

const parseReport = (report: ApiReport): CommunityReport => ({
  id: report.id,
  entryId: report.entry_id,
  entryTitle: report.entry_title,
  reporterId: report.reporter_id,
  reason: report.reason,
  detail: report.detail,
  status: report.status,
  createdAt: report.created_at,
});

export const COMMUNITY_CATEGORIES: { value: string; label: string }[] = [
  { value: 'GENERAL', label: '综合' },
  { value: 'HARDWARE', label: '硬件结构' },
  { value: 'PROTOCOL', label: '通信协议' },
  { value: 'CODE', label: '飞控代码' },
];

export const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  COMMUNITY_CATEGORIES.map((item) => [item.value, item.label]),
);

export const STATUS_LABELS: Record<string, string> = {
  PENDING: '待审核',
  PUBLISHED: '已发布',
  REJECTED: '已驳回',
  REMOVED: '已下架',
};

export const REPORT_REASONS: { value: string; label: string }[] = [
  { value: 'SPAM', label: '垃圾广告' },
  { value: 'WRONG_ANSWER', label: '答案有误' },
  { value: 'COPYRIGHT', label: '涉嫌侵权' },
  { value: 'OTHER', label: '其他问题' },
];

export const REPORT_REASON_LABELS: Record<string, string> = Object.fromEntries(
  REPORT_REASONS.map((item) => [item.value, item.label]),
);

export interface FetchEntriesParams {
  category?: string;
  difficulty?: number;
  limit?: number;
  offset?: number;
}

/** 公开广场：不带令牌，避免失效令牌导致整个列表 401 */
export async function fetchEntries(params: FetchEntriesParams = {}): Promise<CommunityEntry[]> {
  const query = new URLSearchParams();
  if (params.category) query.set('category', params.category);
  if (params.difficulty) query.set('difficulty', String(params.difficulty));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.offset) query.set('offset', String(params.offset));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const data = await requestJson<ApiEntry[]>(`${API_BASE}/api/community/entries${suffix}`);
  return data.map(parseEntry);
}

export async function fetchMyEntries(status?: string): Promise<CommunityEntry[]> {
  const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
  const data = await authRequest<ApiEntry[]>(`/api/community/entries/mine${suffix}`);
  return data.map(parseEntry);
}

/** 发布题目：入库即为待审核状态 */
export async function createEntry(input: CreateEntryInput): Promise<CommunityEntry> {
  const data = await authJson<ApiEntry>(
    '/api/community/entries',
    'POST',
    {
      title: input.title.trim(),
      category: input.category,
      ...(input.nodeKey ? { node_key: input.nodeKey } : {}),
      difficulty: input.difficulty,
      question: input.question.trim(),
      options: input.options.map((option) => option.trim()),
      answer_index: input.answerIndex,
      explanation: input.explanation?.trim() ? input.explanation.trim() : null,
    },
  );
  return parseEntry(data);
}

/** 作者主动下架（后端语义是把条目置为 REMOVED） */
export async function withdrawEntry(entryId: string): Promise<CommunityEntry> {
  const data = await authJson<ApiEntry>(`/api/community/entries/${encodeURIComponent(entryId)}`, 'DELETE');
  return parseEntry(data);
}

export async function playEntry(entryId: string, selectedIndex: number): Promise<PlayResult> {
  const data = await authJson<ApiPlayResult>(
    `/api/community/entries/${encodeURIComponent(entryId)}/play`,
    'POST',
    { selected_index: selectedIndex },
  );
  return parsePlay(data);
}

export async function likeEntry(entryId: string): Promise<LikeResult> {
  const data = await authJson<ApiLikeResult>(
    `/api/community/entries/${encodeURIComponent(entryId)}/like`,
    'POST',
  );
  return { entryId: data.entry_id, liked: data.liked, likeCount: data.like_count };
}

export async function reportEntry(
  entryId: string,
  reason: string,
  detail?: string,
): Promise<CommunityReport> {
  const data = await authJson<ApiReport>(
    `/api/community/entries/${encodeURIComponent(entryId)}/reports`,
    'POST',
    { reason, detail: detail?.trim() ? detail.trim() : null },
  );
  return parseReport(data);
}

export async function fetchReviewQueue(): Promise<AdminEntry[]> {
  const data = await authRequest<ApiAdminEntry[]>('/api/community/review/queue');
  return data.map(parseAdminEntry);
}

export async function reviewEntry(
  entryId: string,
  action: 'approve' | 'reject',
  note?: string,
): Promise<AdminEntry> {
  const data = await authJson<ApiAdminEntry>(
    `/api/community/review/${encodeURIComponent(entryId)}`,
    'POST',
    { action, note: note?.trim() ? note.trim() : null },
  );
  return parseAdminEntry(data);
}

export async function fetchReports(limit = 50): Promise<CommunityReport[]> {
  const data = await authRequest<ApiReport[]>(`/api/community/reports?limit=${limit}`);
  return data.map(parseReport);
}

export async function resolveReport(
  reportId: string,
  action: 'dismiss' | 'remove',
): Promise<CommunityReport> {
  const data = await authJson<ApiReport>(
    `/api/community/reports/${encodeURIComponent(reportId)}/action`,
    'POST',
    { action },
  );
  return parseReport(data);
}

export async function fetchLeaderboard(limit = 10): Promise<LeaderboardRow[]> {
  const data = await requestJson<ApiLeaderboardRow[]>(
    `${API_BASE}/api/community/leaderboard?limit=${limit}`,
  );
  return data.map((row) => ({
    userId: row.user_id,
    username: row.username,
    correctCount: row.correct_count,
    xp: row.xp,
  }));
}
