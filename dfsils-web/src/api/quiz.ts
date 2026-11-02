import { API_BASE } from './base';
import { apiFetch } from './http';

export interface Quiz {
  id: string;
  nodeId: string;
  question: string;
  options: string[];
}

export interface QuizAttemptResult {
  quizId: string;
  nodeId: string;
  selectedIndex: number;
  answerIndex: number;
  correct: boolean;
  explanation: string | null;
  xpAwarded: number;
  alreadyCredited: boolean;
}

interface ApiQuiz {
  id: string;
  node_id: string;
  question: string;
  options: string[];
}

interface ApiQuizAttempt {
  quiz_id: string;
  node_id: string;
  selected_index: number;
  answer_index: number;
  correct: boolean;
  explanation: string | null;
  xp_awarded: number;
  already_credited: boolean;
}

const parseQuiz = (quiz: ApiQuiz): Quiz => ({
  id: quiz.id,
  nodeId: quiz.node_id,
  question: quiz.question,
  options: quiz.options,
});

const parseAttempt = (attempt: ApiQuizAttempt): QuizAttemptResult => ({
  quizId: attempt.quiz_id,
  nodeId: attempt.node_id,
  selectedIndex: attempt.selected_index,
  answerIndex: attempt.answer_index,
  correct: attempt.correct,
  explanation: attempt.explanation,
  xpAwarded: attempt.xp_awarded,
  alreadyCredited: attempt.already_credited,
});

/** 拉取某知识点下的随堂练习（服务端不下发正确答案） */
export async function fetchNodeQuizzes(nodeId: string): Promise<Quiz[]> {
  const response = await apiFetch(`${API_BASE}/api/knowledge/${encodeURIComponent(nodeId)}/quizzes`);
  if (!response.ok) throw new Error(`GET /api/knowledge/${nodeId}/quizzes failed: ${response.status}`);
  return ((await response.json()) as ApiQuiz[]).map(parseQuiz);
}

/** 提交作答，由服务端判卷并决定是否加分 */
export async function submitQuizAttempt(
  quizId: string,
  userId: string,
  selectedIndex: number,
): Promise<QuizAttemptResult> {
  const response = await apiFetch(`${API_BASE}/api/quizzes/${encodeURIComponent(quizId)}/attempts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, selected_index: selectedIndex }),
  });
  if (!response.ok) throw new Error(`POST /api/quizzes/${quizId}/attempts failed: ${response.status}`);
  return parseAttempt((await response.json()) as ApiQuizAttempt);
}
