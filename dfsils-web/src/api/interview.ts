import { apiFetch } from './http';

const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://127.0.0.1:8000';

/** 与后端 app/schemas/interview.py 保持同构 */
export interface InterviewQuestion {
  id: string;
  job_role: string;
  difficulty: number;
  question: string;
  reference_answer: string | null;
}

/** 本地词法 + 向量混合检索到的知识库依据（可切换外部 embedding） */
export interface RagEvidence {
  node_id: string;
  node_key?: string | null;
  title: string;
  category: string;
  difficulty: number;
  source_url: string | null;
  snippet: string;
  /** 片段级引用：章节、字符偏移与短引用，用于定位原文 */
  chunk_id?: string | null;
  section?: string | null;
  offset_start?: number | null;
  offset_end?: number | null;
  quote?: string | null;
  score: number;
  rerank_score?: number | null;
}

export type InterviewSessionStatus = 'IN_PROGRESS' | 'FINISHED' | 'ABORTED';

export type InterviewTurnStatus = 'ANSWERED' | 'SKIPPED';

export interface InterviewTurn {
  question_id: string;
  question: string;
  answer: string;
  /** LLM 评分为 0–100；降级规则评分时上限 70，具体看 mode */
  score: number | null;
  dimensions: Record<string, number> | null;
  follow_up: string | null;
  hits: string[];
  misses: string[];
  feedback: string | null;
  sources: string[];
  evidence: RagEvidence[];
  /** 知识库没有检索到高相关依据时为 true，评分置信度低 */
  low_evidence: boolean;
  follow_up_answers: string[];
  pending: boolean;
  mode: string | null;
  /** 后端状态机：正常作答为 ANSWERED，超时/手动跳过为 SKIPPED（不计分） */
  status?: InterviewTurnStatus;
  skip_reason?: string | null;
  skipped_at?: string | null;
  answered_at?: string | null;
  follow_up_skipped?: boolean;
}

export interface InterviewSession {
  id: string;
  user_id: string;
  job_role: string;
  status: InterviewSessionStatus;
  question_ids: string[];
  turn_index: number;
  turns: InterviewTurn[];
  total_score: number;
  created_at: string;
  finished_at: string | null;
  next_question: InterviewQuestion | null;
  /** 非空时表示当前题有一次待回答的追问 */
  pending_follow_up: string | null;
}

export interface InterviewTroubleshootingNode {
  id: string;
  title: string;
  category: string;
  difficulty: number;
  hops: number;
}

/** 复盘用的排查线索：依据命中的知识点若在排查链上，给出相邻的原因与处置 */
export interface InterviewTroubleshooting {
  roles: string[];
  symptoms: InterviewTroubleshootingNode[];
  causes: InterviewTroubleshootingNode[];
  actions: InterviewTroubleshootingNode[];
}

export interface InterviewReportQuestion {
  questionId: string;
  question: string;
  answer: string;
  score: number;
  hits: string[];
  misses: string[];
  feedback: string | null;
  sources: string[];
  evidence: RagEvidence[];
  lowEvidence: boolean;
  followUpAnswers: string[];
  dimension: string;
  /** 为空表示这道题的依据没有落在排查链上 */
  troubleshooting?: InterviewTroubleshooting | null;
}

export interface InterviewWeakNode {
  nodeId: string;
  title: string;
  category: string;
  score: number;
}

export interface InterviewSkippedQuestion {
  questionId: string;
  question: string;
  /** MANUAL 手动跳过 / TIMEOUT 超过 10 分钟未作答自动跳过 */
  skipReason: string | null;
  skippedAt: string | null;
}

export interface InterviewReport {
  sessionId: string;
  jobRole: string;
  status: string;
  totalScore: number;
  grade: string;
  dimensions: Record<string, number>;
  perQuestion: InterviewReportQuestion[];
  weakNodes: InterviewWeakNode[];
  recommendations: string[];
  degraded: boolean;
  scoringMode: string;
  /** 当前检索模式：hybrid 为本地词法 + 向量混合检索 */
  ragMode: string;
  /** 检索依据不足的题目数量 */
  lowEvidenceCount: number;
  scoringNote: string;
  finishedAt: string | null;
  skippedCount: number;
  skippedQuestions: InterviewSkippedQuestion[];
}

/** 当前题库只有飞控工程师一个岗位，后续扩岗时在这里追加 */
export const JOB_ROLES = [
  { value: 'FLIGHT_CONTROL_ENGINEER', label: '飞控工程师' },
] as const;

const parseError = async (response: Response, fallback: string): Promise<string> => {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === 'string') return body.detail;
  } catch {
    // 响应不是 JSON，退回状态码信息
  }
  return `${fallback}: ${response.status}`;
};

export async function startInterviewSession(
  userId: string,
  jobRole: string,
  questionCount: number,
): Promise<InterviewSession> {
  const response = await apiFetch(`${API_BASE}/api/interview/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, job_role: jobRole, question_count: questionCount }),
  });
  if (!response.ok) {
    throw new Error(await parseError(response, 'POST /api/interview/sessions failed'));
  }
  return (await response.json()) as InterviewSession;
}

export async function fetchInterviewSessions(userId: string): Promise<InterviewSession[]> {
  const params = new URLSearchParams({ user_id: userId });
  const response = await apiFetch(`${API_BASE}/api/interview/sessions?${params.toString()}`);
  if (!response.ok) {
    throw new Error(await parseError(response, 'GET /api/interview/sessions failed'));
  }
  return (await response.json()) as InterviewSession[];
}

export async function fetchInterviewSession(sessionId: string): Promise<InterviewSession> {
  const response = await apiFetch(
    `${API_BASE}/api/interview/sessions/${encodeURIComponent(sessionId)}`,
  );
  if (!response.ok) {
    throw new Error(await parseError(response, 'GET /api/interview/sessions/{id} failed'));
  }
  return (await response.json()) as InterviewSession;
}

export async function fetchInterviewReport(sessionId: string): Promise<InterviewReport> {
  const response = await apiFetch(
    `${API_BASE}/api/interview/sessions/${encodeURIComponent(sessionId)}/report`,
  );
  if (!response.ok) {
    throw new Error(await parseError(response, 'GET /api/interview/sessions/{id}/report failed'));
  }
  return (await response.json()) as InterviewReport;
}

export async function finishInterviewSession(sessionId: string): Promise<InterviewSession> {
  const response = await apiFetch(
    `${API_BASE}/api/interview/sessions/${encodeURIComponent(sessionId)}/finish`,
    { method: 'POST' },
  );
  if (!response.ok) {
    throw new Error(await parseError(response, 'POST /api/interview/sessions/{id}/finish failed'));
  }
  return (await response.json()) as InterviewSession;
}

export async function submitInterviewAnswer(
  sessionId: string,
  answer: string,
): Promise<InterviewSession> {
  const response = await apiFetch(
    `${API_BASE}/api/interview/sessions/${encodeURIComponent(sessionId)}/answer`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer }),
    },
  );
  if (!response.ok) {
    throw new Error(await parseError(response, 'POST /api/interview/sessions/{id}/answer failed'));
  }
  return (await response.json()) as InterviewSession;
}

export async function skipInterviewQuestion(sessionId: string): Promise<InterviewSession> {
  const response = await apiFetch(
    `${API_BASE}/api/interview/sessions/${encodeURIComponent(sessionId)}/skip`,
    { method: 'POST' },
  );
  if (!response.ok) {
    throw new Error(await parseError(response, 'POST /api/interview/sessions/{id}/skip failed'));
  }
  return (await response.json()) as InterviewSession;
}

export async function abortInterviewSession(sessionId: string): Promise<InterviewSession> {
  const response = await apiFetch(
    `${API_BASE}/api/interview/sessions/${encodeURIComponent(sessionId)}/abort`,
    { method: 'POST' },
  );
  if (!response.ok) {
    throw new Error(await parseError(response, 'POST /api/interview/sessions/{id}/abort failed'));
  }
  return (await response.json()) as InterviewSession;
}

/* ----------------------------- SSE 流式作答 ----------------------------- */

export interface InterviewStreamHandlers {
  onStart?: (payload: { sessionId: string; turnIndex: number }) => void;
  onEvaluation?: (payload: {
    turn: InterviewTurn | null;
    turnIndex: number;
    status: InterviewSessionStatus;
  }) => void;
  onSession?: (session: InterviewSession) => void;
  onReport?: (report: InterviewReport) => void;
}

export interface InterviewStreamResult {
  session: InterviewSession | null;
  report: InterviewReport | null;
}

/**
 * 消费后端 SSE：start → evaluation → session →（report）→ done。
 * POST 带 body，无法用 EventSource，这里用 fetch + ReadableStream 手工解析 `event:` / `data:` 帧。
 */
export async function streamInterviewAnswer(
  sessionId: string,
  answer: string,
  handlers: InterviewStreamHandlers = {},
): Promise<InterviewStreamResult> {
  // SSE 流式作答不能退避重试：重发会让同一题被重复判卷，且流一旦开始就不可重放
  const response = await fetch(
    `${API_BASE}/api/interview/sessions/${encodeURIComponent(sessionId)}/answer/stream`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ answer }),
    },
  );
  if (!response.ok) {
    throw new Error(
      await parseError(response, 'POST /api/interview/sessions/{id}/answer/stream failed'),
    );
  }
  if (!response.body) {
    throw new Error('当前浏览器不支持流式响应');
  }

  const result: InterviewStreamResult = { session: null, report: null };
  let streamError: string | null = null;

  const dispatch = (frame: string) => {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length === 0) return;

    let payload: unknown;
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch {
      console.warn('忽略无法解析的 SSE 数据帧', frame);
      return;
    }

    switch (event) {
      case 'start':
        handlers.onStart?.(payload as { sessionId: string; turnIndex: number });
        break;
      case 'evaluation':
        handlers.onEvaluation?.(
          payload as {
            turn: InterviewTurn | null;
            turnIndex: number;
            status: InterviewSessionStatus;
          },
        );
        break;
      case 'session': {
        const session = payload as InterviewSession;
        result.session = session;
        handlers.onSession?.(session);
        break;
      }
      case 'report': {
        const report = payload as InterviewReport;
        result.report = report;
        handlers.onReport?.(report);
        break;
      }
      case 'error': {
        const detail = (payload as { detail?: unknown }).detail;
        streamError = typeof detail === 'string' ? detail : '评分失败，请稍后重试';
        break;
      }
      default:
        break;
    }
  };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      dispatch(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) dispatch(buffer);

  if (streamError) throw new Error(streamError);
  return result;
}

/* ----------------------------- 历史与统计 ----------------------------- */

export interface InterviewHistoryItem {
  id: string;
  job_role: string;
  status: InterviewSessionStatus;
  question_total: number;
  answered: number;
  skipped_count: number;
  total_score: number | null;
  grade: string | null;
  weak_count: number;
  scoring_mode: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface InterviewTrendPoint {
  session_id: string;
  score: number;
  grade: string;
  finished_at: string;
}

export interface InterviewWeakAggregate {
  node_id: string;
  title: string;
  category: string;
  score: number;
  count: number;
}

export interface InterviewStats {
  total_sessions: number;
  finished_sessions: number;
  aborted_sessions: number;
  in_progress_sessions: number;
  scored_sessions: number;
  average_score: number | null;
  best_score: number | null;
  latest: InterviewTrendPoint | null;
  trend: InterviewTrendPoint[];
  dimension_averages: Record<string, number> | null;
  grade_counts: Record<string, number>;
  scoring_mode_counts: Record<string, number>;
  low_evidence_total: number;
  weak_nodes: InterviewWeakAggregate[];
}

export async function fetchInterviewHistory(userId: string): Promise<InterviewHistoryItem[]> {
  const params = new URLSearchParams({ user_id: userId });
  const response = await apiFetch(`${API_BASE}/api/interview/history?${params.toString()}`);
  if (!response.ok) {
    throw new Error(await parseError(response, 'GET /api/interview/history failed'));
  }
  return (await response.json()) as InterviewHistoryItem[];
}

export async function fetchInterviewStats(userId: string): Promise<InterviewStats> {
  const params = new URLSearchParams({ user_id: userId });
  const response = await apiFetch(`${API_BASE}/api/interview/stats?${params.toString()}`);
  if (!response.ok) {
    throw new Error(await parseError(response, 'GET /api/interview/stats failed'));
  }
  return (await response.json()) as InterviewStats;
}
