import { API_BASE } from './base';
import { apiFetch } from './http';

export interface CandidateQuiz {
  id: string;
  question: string;
  options: string[];
  answer_index: number;
  explanation: string | null;
}

export interface CandidateInterview {
  id: string;
  question: string;
  rubric_keywords: string[];
  reference_answer: string | null;
  follow_up_seeds: string[];
}

export interface Candidate {
  node_id: string;
  node_key: string;
  title: string;
  category: string;
  difficulty: number;
  status: string;
  review_status: string;
  warnings: string[];
  source_url: string | null;
  summary: string;
  quiz_count: number;
  has_interview: boolean;
  /** 人工审核时指定的 3D 部件锚点；未关联部件时为 null */
  model_anchor: Record<string, unknown> | null;
  updated_at: string | null;
}

export interface CandidateDetail extends Candidate {
  content_markdown: string;
  quizzes: CandidateQuiz[];
  interview_questions: CandidateInterview[];
}

export interface StageInfo {
  status: string;
  count: number;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  detail: Record<string, number>;
}

export interface PipelineRun {
  run_id: string;
  source: string;
  status: string;
  created_at: string;
  updated_at: string;
  options: Record<string, unknown>;
  stages: Record<string, StageInfo>;
  stats: Record<string, number>;
  structurizer: string;
  degraded: boolean;
  error: string | null;
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await apiFetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!response.ok) {
    throw new Error(`${init?.method ?? 'GET'} ${path} failed: ${response.status}`);
  }
  return (await response.json()) as T;
};

export async function fetchCandidates(
  status?: string,
  limit = 200,
): Promise<Candidate[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (status) query.set('status', status);
  return request<Candidate[]>(`/api/pipeline/candidates?${query.toString()}`);
}

export async function fetchCandidate(nodeId: string): Promise<CandidateDetail> {
  return request<CandidateDetail>(
    `/api/pipeline/candidates/${encodeURIComponent(nodeId)}`,
  );
}

export async function fetchPipelineRuns(limit = 5): Promise<PipelineRun[]> {
  return request<PipelineRun[]>(`/api/pipeline/runs?limit=${limit}`);
}

export async function fetchPipelineRun(runId: string): Promise<PipelineRun> {
  return request<PipelineRun>(`/api/pipeline/runs/${encodeURIComponent(runId)}`);
}

export async function approveCandidate(nodeId: string): Promise<CandidateDetail> {
  return request<CandidateDetail>(
    `/api/pipeline/candidates/${encodeURIComponent(nodeId)}/approve`,
    {
      method: 'POST',
      body: JSON.stringify({ reviewer: 'web-reviewer' }),
    },
  );
}

export async function rejectCandidate(
  nodeId: string,
  reason: string,
): Promise<CandidateDetail> {
  return request<CandidateDetail>(
    `/api/pipeline/candidates/${encodeURIComponent(nodeId)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify({ reviewer: 'web-reviewer', reason }),
    },
  );
}

export async function publishCandidate(nodeId: string): Promise<CandidateDetail> {
  return request<CandidateDetail>(
    `/api/pipeline/candidates/${encodeURIComponent(nodeId)}/publish`,
    {
      method: 'POST',
      body: JSON.stringify({ reviewer: 'web-reviewer' }),
    },
  );
}

export interface CandidateAnchor {
  partId?: string;
  x: number;
  y: number;
  z: number;
}

/** 传 null 解除 3D 部件关联；已发布条目后端会返回 409 */
export async function updateCandidateAnchor(
  nodeId: string,
  anchor: CandidateAnchor | null,
): Promise<CandidateDetail> {
  return request<CandidateDetail>(
    `/api/pipeline/candidates/${encodeURIComponent(nodeId)}/anchor`,
    {
      method: 'PATCH',
      body: JSON.stringify({ anchor }),
    },
  );
}

export async function batchApproveCandidates(
  limit = 50,
): Promise<{ approved: number; node_ids: string[] }> {
  return request<{ approved: number; node_ids: string[] }>(
    `/api/pipeline/candidates/batch-approve?limit=${limit}`,
    { method: 'POST' },
  );
}
