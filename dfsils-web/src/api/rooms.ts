import { API_BASE } from './base';
import { authJson, authRequest } from './auth';
import { requestJson } from './http';

/**
 * 实时房间：REST 负责建房/查询/开局，对战过程全部走 WebSocket。
 * 服务端载荷为 snake_case，这里统一转成前端 camelCase。
 */

export interface RoomParticipant {
  userId: string;
  username: string;
  score: number;
  correctCount: number;
  totalMs: number;
  connected: boolean;
}

export interface RoomRankingRow {
  rank: number;
  userId: string;
  username: string;
  score: number;
  correctCount: number;
  totalMs: number;
}

export interface RoomSnapshot {
  id: string;
  hostId: string;
  status: string;
  questionSource: string;
  questionCount: number;
  secondsPerQuestion: number;
  currentIndex: number;
  /** 仅 WS 推送的 state 携带，用于校准本地倒计时 */
  remainingMs: number;
  participants: RoomParticipant[];
  ranking: RoomRankingRow[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface RoomQuestion {
  ref: string;
  prompt: string;
  options: string[];
  category: string;
  difficulty: number;
  source: string;
}

export interface RoomAnswerResult {
  index: number;
  selectedIndex: number;
  answerIndex: number;
  correct: boolean;
  gain: number;
  score: number;
}

export type RoomMessage =
  | { type: 'state'; room: RoomSnapshot }
  | {
      type: 'question';
      index: number;
      total: number;
      seconds: number;
      remainingMs: number;
      question: RoomQuestion;
      /** 重连时恢复本人对当前题的作答反馈 */
      yourAnswer?: RoomAnswerResult;
    }
  | ({ type: 'answer_result' } & RoomAnswerResult)
  | { type: 'finished'; room: RoomSnapshot; ranking: RoomRankingRow[] }
  | { type: 'error'; detail: string }
  | { type: 'pong' }
  | { type: 'unknown'; rawType: string };

export interface CreateRoomInput {
  entryIds: string[];
  includeBuiltin?: boolean;
  questionCount?: number;
  secondsPerQuestion?: number;
}

export const ROOM_STATUS_LABELS: Record<string, string> = {
  WAITING: '等待开局',
  PLAYING: '对战中',
  FINISHED: '已结束',
};

export const ROOM_CLOSE_REASONS: Record<number, string> = {
  4401: '访问令牌无效或已过期，请刷新页面重新登录',
  4403: '无法加入：对局已开始或房间已满',
  4404: '房间不存在或已失效',
  4409: '对局已结束',
};

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const parseParticipant = (raw: Record<string, unknown>): RoomParticipant => ({
  userId: asString(raw.user_id),
  username: asString(raw.username),
  score: asNumber(raw.score),
  correctCount: asNumber(raw.correct_count),
  totalMs: asNumber(raw.total_ms),
  connected: raw.connected === true,
});

const parseRankingRow = (raw: Record<string, unknown>): RoomRankingRow => ({
  rank: asNumber(raw.rank),
  userId: asString(raw.user_id),
  username: asString(raw.username),
  score: asNumber(raw.score),
  correctCount: asNumber(raw.correct_count),
  totalMs: asNumber(raw.total_ms),
});

export const parseRoomSnapshot = (raw: unknown): RoomSnapshot => {
  const data = (raw ?? {}) as Record<string, unknown>;
  const participants = Array.isArray(data.participants)
    ? data.participants.map((item) => parseParticipant((item ?? {}) as Record<string, unknown>))
    : [];
  const ranking = Array.isArray(data.ranking)
    ? data.ranking.map((item) => parseRankingRow((item ?? {}) as Record<string, unknown>))
    : [];
  return {
    id: asString(data.id),
    hostId: asString(data.host_id),
    status: asString(data.status),
    questionSource: asString(data.question_source),
    questionCount: asNumber(data.question_count),
    secondsPerQuestion: asNumber(data.seconds_per_question),
    currentIndex: asNumber(data.current_index),
    remainingMs: asNumber(data.remaining_ms),
    participants,
    ranking,
    createdAt: asString(data.created_at),
    startedAt: typeof data.started_at === 'string' ? data.started_at : null,
    finishedAt: typeof data.finished_at === 'string' ? data.finished_at : null,
  };
};

const parseQuestion = (raw: unknown): RoomQuestion => {
  const data = (raw ?? {}) as Record<string, unknown>;
  return {
    ref: asString(data.ref),
    prompt: asString(data.prompt),
    options: Array.isArray(data.options) ? data.options.map((option) => String(option)) : [],
    category: asString(data.category),
    difficulty: asNumber(data.difficulty),
    source: asString(data.source),
  };
};

/** 解析服务端单条 WS 消息；未知结构返回 unknown，页面据此忽略 */
export const parseRoomMessage = (raw: string): RoomMessage => {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { type: 'unknown', rawType: 'invalid-json' };
  }
  const type = asString(data.type);

  switch (type) {
    case 'state':
      return { type: 'state', room: parseRoomSnapshot(data.room) };
    case 'question': {
      const answer = data.your_answer as Record<string, unknown> | undefined;
      return {
        type: 'question',
        index: asNumber(data.index),
        total: asNumber(data.total),
        seconds: asNumber(data.seconds),
        remainingMs: asNumber(data.remaining_ms),
        question: parseQuestion(data.question),
        ...(answer
          ? {
              yourAnswer: {
                index: asNumber(answer.index),
                selectedIndex: asNumber(answer.selected_index),
                answerIndex: asNumber(answer.answer_index),
                correct: answer.correct === true,
                gain: asNumber(answer.gain),
                score: asNumber(answer.score),
              },
            }
          : {}),
      };
    }
    case 'answer_result':
      return {
        type: 'answer_result',
        index: asNumber(data.index),
        selectedIndex: asNumber(data.selected_index),
        answerIndex: asNumber(data.answer_index),
        correct: data.correct === true,
        gain: asNumber(data.gain),
        score: asNumber(data.score),
      };
    case 'finished':
      return {
        type: 'finished',
        room: parseRoomSnapshot(data.room),
        ranking: Array.isArray(data.ranking)
          ? data.ranking.map((item) => parseRankingRow((item ?? {}) as Record<string, unknown>))
          : [],
      };
    case 'error':
      return { type: 'error', detail: asString(data.detail, '房间发生未知错误') };
    case 'pong':
      return { type: 'pong' };
    default:
      return { type: 'unknown', rawType: type };
  }
};

export async function createRoom(input: CreateRoomInput): Promise<RoomSnapshot> {
  const data = await authJson<unknown>('/api/rooms', 'POST', {
    entry_ids: input.entryIds,
    include_builtin: input.includeBuiltin ?? false,
    question_count: input.questionCount ?? 5,
    seconds_per_question: input.secondsPerQuestion ?? 20,
  });
  return parseRoomSnapshot(data);
}

/** 房间快照可公开读取，令牌失效时也不影响观战前判断 */
export async function fetchRoom(roomId: string): Promise<RoomSnapshot> {
  const data = await requestJson<unknown>(`${API_BASE}/api/rooms/${encodeURIComponent(roomId)}`);
  return parseRoomSnapshot(data);
}

export async function startRoom(roomId: string): Promise<RoomSnapshot> {
  const data = await authRequest<unknown>(`/api/rooms/${encodeURIComponent(roomId)}/start`, {
    method: 'POST',
  });
  return parseRoomSnapshot(data);
}

/** http → ws、https → wss，令牌放查询串（浏览器 WS 不能自定义请求头） */
export function roomSocketUrl(roomId: string, token: string): string {
  const wsBase = API_BASE.replace(/^http/i, 'ws').replace(/\/$/, '');
  return `${wsBase}/api/rooms/${encodeURIComponent(roomId)}/ws?token=${encodeURIComponent(token)}`;
}
