import { API_BASE } from './base';
import { apiFetch } from './http';
import { DEMO_MODE, isRuntimeFallback } from './demo';

export interface MentorCitation {
  nodeId: string;
  nodeKey?: string;
  title: string;
  category: string;
  snippet: string;
  sourceUrl: string | null;
  /** 片段级引用：章节、字符偏移与短引用 */
  chunkId?: string;
  section?: string;
  offsetStart?: number;
  offsetEnd?: number;
  quote?: string;
  score: number;
  rerankScore?: number;
}

export interface MentorInfo {
  suggestions: string[];
  llmEnabled: boolean;
}

/** 排查线索：引用命中的知识点若挂在「现象 ↔ 原因 ↔ 处置」链上，一并返回 */
export interface MentorTroubleshootingNode {
  id: string;
  title: string;
  category: string;
  difficulty: number;
  hops: number;
}

export interface MentorTroubleshooting {
  nodeId: string;
  roles: string[];
  symptoms: MentorTroubleshootingNode[];
  causes: MentorTroubleshootingNode[];
  actions: MentorTroubleshootingNode[];
}

export interface MentorAnswer {
  question: string;
  answer: string;
  /** llm：模型基于片段作答；retrieval：未接模型，返回知识库原文摘录 */
  mode: string;
  citations: MentorCitation[];
  lowEvidence: boolean;
  suggestions: string[];
  llmEnabled: boolean;
  troubleshooting?: MentorTroubleshooting | null;
}

/** 流式收尾的完整结果：degraded 表示模型中途失败或只回空白，已切回知识库摘录 */
export interface MentorStreamAnswer extends MentorAnswer {
  degraded: boolean;
}

/** meta 帧先到：引用与依据状态在正文之前就可以渲染 */
export interface MentorStreamMeta {
  question: string;
  mode: string;
  citations: MentorCitation[];
  lowEvidence: boolean;
  suggestions: string[];
  llmEnabled: boolean;
  troubleshooting?: MentorTroubleshooting | null;
}

export interface MentorStreamHandlers {
  onMeta?: (meta: MentorStreamMeta) => void;
  onDelta?: (text: string) => void;
  onDone?: (answer: MentorStreamAnswer) => void;
}

interface ApiMentorCitation {
  node_id: string;
  node_key?: string | null;
  title: string;
  category: string;
  snippet: string;
  source_url: string | null;
  chunk_id?: string | null;
  section?: string | null;
  offset_start?: number | null;
  offset_end?: number | null;
  quote?: string | null;
  score: number;
  rerank_score?: number | null;
}

interface ApiMentorInfo {
  suggestions: string[];
  llm_enabled: boolean;
}

interface ApiMentorAnswer {
  question: string;
  answer: string;
  mode: string;
  citations: ApiMentorCitation[];
  low_evidence: boolean;
  suggestions: string[];
  llm_enabled: boolean;
  /** 仅流式 done 帧返回 */
  degraded?: boolean;
  /** 流式错误收尾时为 false */
  ok?: boolean;
  troubleshooting?: ApiTroubleshooting | null;
}

interface ApiTroubleshootingNode {
  id: string;
  title: string;
  category: string;
  difficulty: number;
  hops: number;
}

interface ApiTroubleshooting {
  node_id: string;
  roles: string[];
  symptoms: ApiTroubleshootingNode[];
  causes: ApiTroubleshootingNode[];
  actions: ApiTroubleshootingNode[];
}

const mapTroubleshooting = (
  item: ApiTroubleshooting | null | undefined,
): MentorTroubleshooting | null => {
  if (!item) return null;
  const toNode = (node: ApiTroubleshootingNode): MentorTroubleshootingNode => ({
    id: node.id,
    title: node.title,
    category: node.category,
    difficulty: node.difficulty,
    hops: node.hops,
  });
  return {
    nodeId: item.node_id,
    roles: item.roles,
    symptoms: item.symptoms.map(toNode),
    causes: item.causes.map(toNode),
    actions: item.actions.map(toNode),
  };
};

const mapCitation = (item: ApiMentorCitation): MentorCitation => ({
  nodeId: item.node_id,
  nodeKey: item.node_key ?? undefined,
  title: item.title,
  category: item.category,
  snippet: item.snippet,
  sourceUrl: item.source_url,
  chunkId: item.chunk_id ?? undefined,
  section: item.section ?? undefined,
  offsetStart: item.offset_start ?? undefined,
  offsetEnd: item.offset_end ?? undefined,
  quote: item.quote ?? undefined,
  score: item.score,
  rerankScore: item.rerank_score ?? undefined,
});

export async function fetchMentorInfo(): Promise<MentorInfo> {
  const response = await apiFetch(`${API_BASE}/api/ai/mentor`);
  if (!response.ok) throw new Error(`GET /api/ai/mentor failed: ${response.status}`);
  const data = (await response.json()) as ApiMentorInfo;
  return { suggestions: data.suggestions, llmEnabled: data.llm_enabled };
}

export async function askMentor(question: string, userId?: string | null): Promise<MentorAnswer> {
  const response = await apiFetch(`${API_BASE}/api/ai/mentor/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, user_id: userId ?? null }),
  });
  if (!response.ok) throw new Error(`POST /api/ai/mentor/ask failed: ${response.status}`);
  const data = (await response.json()) as ApiMentorAnswer;
  return {
    question: data.question,
    answer: data.answer,
    mode: data.mode,
    citations: data.citations.map(mapCitation),
    lowEvidence: data.low_evidence,
    suggestions: data.suggestions,
    llmEnabled: data.llm_enabled,
    troubleshooting: mapTroubleshooting(data.troubleshooting),
  };
}

/**
 * 消费后端 SSE：meta → delta（可多帧）→ done；error 帧会在流结束后抛出。
 * POST 带 body，无法用 EventSource，这里用 fetch + ReadableStream 手工解析帧。
 */
export async function askMentorStream(
  question: string,
  userId?: string | null,
  handlers: MentorStreamHandlers = {},
): Promise<MentorStreamAnswer | null> {
  if (DEMO_MODE || isRuntimeFallback()) {
    const answer = await askMentor(question, userId);
    const result = { ...answer, degraded: false };
    handlers.onMeta?.(answer);
    handlers.onDelta?.(answer.answer);
    handlers.onDone?.(result);
    return result;
  }

  // 流式请求不重试：重发会让同一问题重复作答，且流一旦开始就不可重放
  const response = await fetch(`${API_BASE}/api/ai/mentor/ask/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ question, user_id: userId ?? null }),
  });
  if (!response.ok) {
    throw new Error(`POST /api/ai/mentor/ask/stream failed: ${response.status}`);
  }
  if (!response.body) throw new Error('当前浏览器不支持流式响应');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const result: { data: MentorStreamAnswer | null } = { data: null };
  let streamError: string | null = null;
  let buffer = '';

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
      case 'meta': {
        const meta = payload as {
          question: string;
          mode: string;
          citations: ApiMentorCitation[];
          low_evidence: boolean;
          suggestions: string[];
          llm_enabled: boolean;
          troubleshooting?: ApiTroubleshooting | null;
        };
        handlers.onMeta?.({
          question: meta.question,
          mode: meta.mode,
          citations: meta.citations.map(mapCitation),
          lowEvidence: meta.low_evidence,
          suggestions: meta.suggestions,
          llmEnabled: meta.llm_enabled,
          troubleshooting: mapTroubleshooting(meta.troubleshooting),
        });
        break;
      }
      case 'delta': {
        const text = (payload as { text?: unknown }).text;
        if (typeof text === 'string' && text) handlers.onDelta?.(text);
        break;
      }
      case 'done': {
        const done = payload as Partial<ApiMentorAnswer>;
        // 异常收尾时后端只发 {"ok": false}，正文结果仍需走 error 抛错
        if (done.ok === false) break;
        const answer: MentorStreamAnswer = {
          question: done.question ?? question,
          answer: done.answer ?? '',
          mode: done.mode ?? 'retrieval',
          citations: (done.citations ?? []).map(mapCitation),
          lowEvidence: done.low_evidence ?? false,
          suggestions: done.suggestions ?? [],
          llmEnabled: done.llm_enabled ?? false,
          degraded: done.degraded ?? false,
          troubleshooting: mapTroubleshooting(done.troubleshooting),
        };
        result.data = answer;
        handlers.onDone?.(answer);
        break;
      }
      case 'error': {
        const detail = (payload as { detail?: unknown }).detail;
        streamError =
          typeof detail === 'string' && detail.trim()
            ? detail
            : '导师暂时无法作答，请稍后重试';
        break;
      }
      default:
        break;
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        dispatch(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');
      }
    }
    // 流结束时可能还残留最后一帧（后端正常会以 \n\n 收尾）
    buffer += decoder.decode();
    if (buffer.trim()) dispatch(buffer);
  } finally {
    reader.releaseLock();
  }

  if (streamError) throw new Error(streamError);
  return result.data;
}
