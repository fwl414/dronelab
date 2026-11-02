import { API_BASE } from './base';
import { apiFetch } from './http';

/** 与后端 app/schemas/review.py 保持同构 */
export interface ProgressNode {
  nodeId: string;
  title: string;
  category: string;
  difficulty: number;
  unlocked: boolean;
  completed: boolean;
  quizTotal: number;
  quizCorrect: number;
  weak: boolean;
}

export interface Mistake {
  quizId: string;
  nodeId: string;
  nodeTitle: string;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string | null;
  wrongCount: number;
  mastered: boolean;
  lastWrongAt: string;
}

export interface ActionLogEntry {
  id: string;
  sessionId: string;
  actionType: string;
  payload: {
    nodeId?: string;
    quizId?: string;
    correct?: boolean;
    xpAwarded?: number;
    taskId?: string;
    startPort?: string;
    endPort?: string;
  };
  timestamp: string;
}

interface ApiProgressNode {
  node_id: string;
  title: string;
  category: string;
  difficulty: number;
  unlocked: boolean;
  completed: boolean;
  quiz_total: number;
  quiz_correct: number;
  weak: boolean;
}

interface ApiMistake {
  quiz_id: string;
  node_id: string;
  node_title: string;
  question: string;
  options: string[];
  answer_index: number;
  explanation: string | null;
  wrong_count: number;
  mastered: boolean;
  last_wrong_at: string;
}

interface ApiActionLog {
  id: string;
  session_id: string;
  action_type: string;
  payload: ActionLogEntry['payload'];
  timestamp: string;
}

/** 探索、练习与接线分别挂在三个逻辑会话下，复盘时合并成一条时间轴 */
const TIMELINE_SESSION_IDS = ['lab_explore', 'practice', 'wiring'];

export async function fetchProgress(userId: string): Promise<ProgressNode[]> {
  const params = new URLSearchParams({ user_id: userId });
  const response = await apiFetch(`${API_BASE}/api/progress?${params.toString()}`);
  if (!response.ok) throw new Error(`GET /api/progress failed: ${response.status}`);
  const nodes = (await response.json()) as ApiProgressNode[];
  return nodes.map((node) => ({
    nodeId: node.node_id,
    title: node.title,
    category: node.category,
    difficulty: node.difficulty,
    unlocked: node.unlocked,
    completed: node.completed,
    quizTotal: node.quiz_total,
    quizCorrect: node.quiz_correct,
    weak: node.weak,
  }));
}

export async function fetchMistakes(userId: string): Promise<Mistake[]> {
  const params = new URLSearchParams({ user_id: userId });
  const response = await apiFetch(`${API_BASE}/api/review/mistakes?${params.toString()}`);
  if (!response.ok) throw new Error(`GET /api/review/mistakes failed: ${response.status}`);
  const mistakes = (await response.json()) as ApiMistake[];
  return mistakes.map((mistake) => ({
    quizId: mistake.quiz_id,
    nodeId: mistake.node_id,
    nodeTitle: mistake.node_title,
    question: mistake.question,
    options: mistake.options,
    answerIndex: mistake.answer_index,
    explanation: mistake.explanation,
    wrongCount: mistake.wrong_count,
    mastered: mistake.mastered,
    lastWrongAt: mistake.last_wrong_at,
  }));
}

/** 拉取黑匣子记录并按时间合并，供复盘页回放 */
export async function fetchTimeline(userId: string): Promise<ActionLogEntry[]> {
  const responses = await Promise.all(
    TIMELINE_SESSION_IDS.map((sessionId) => {
      const params = new URLSearchParams({ user_id: userId, session_id: sessionId });
      return apiFetch(`${API_BASE}/api/action-logs?${params.toString()}`);
    }),
  );

  const logs: ApiActionLog[] = [];
  for (const response of responses) {
    if (!response.ok) throw new Error(`GET /api/action-logs failed: ${response.status}`);
    logs.push(...((await response.json()) as ApiActionLog[]));
  }

  return logs
    .map((log) => ({
      id: log.id,
      sessionId: log.session_id,
      actionType: log.action_type,
      payload: log.payload ?? {},
      timestamp: log.timestamp,
    }))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}
