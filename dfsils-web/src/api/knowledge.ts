import type { KnowledgeNode, NodeCategory } from '../types';
import { API_BASE } from './base';
import { apiFetch } from './http';

interface ApiKnowledgeNode {
  id: string;
  node_key?: string | null;
  title: string;
  category: NodeCategory;
  difficulty: number;
  content_markdown: string;
  video_url: string | null;
}

/** 后端正文是 Markdown，交给 MarkdownLite 渲染，这里只做字段映射 */
const toKnowledgeNode = (node: ApiKnowledgeNode): KnowledgeNode => ({
  id: node.id,
  nodeKey: node.node_key ?? undefined,
  title: node.title,
  category: node.category,
  difficulty: node.difficulty,
  content: node.content_markdown,
  videoUrl: node.video_url ?? undefined,
});

export async function fetchKnowledgeNodes(): Promise<KnowledgeNode[]> {
  // 后端默认只返回 50 条，知识图谱需要覆盖全部已发布节点
  const response = await apiFetch(`${API_BASE}/api/knowledge?limit=200`);
  if (!response.ok) {
    throw new Error(`GET /api/knowledge failed: ${response.status}`);
  }
  const data = (await response.json()) as ApiKnowledgeNode[];
  return data.map(toKnowledgeNode);
}

export async function fetchKnowledgeNode(id: string): Promise<KnowledgeNode> {
  const response = await apiFetch(`${API_BASE}/api/knowledge/${encodeURIComponent(id)}`);
  if (!response.ok) {
    throw new Error(`GET /api/knowledge/${id} failed: ${response.status}`);
  }
  return toKnowledgeNode((await response.json()) as ApiKnowledgeNode);
}

export interface KnowledgeSearchHit {
  nodeId: string;
  nodeKey?: string;
  title: string;
  category: NodeCategory;
  difficulty: number;
  sourceUrl?: string;
  snippet: string;
  /** 片段级引用：章节、字符偏移与短引用，可用于回查原文 */
  chunkId?: string;
  section?: string;
  offsetStart?: number;
  offsetEnd?: number;
  quote?: string;
  score: number;
  rerankScore?: number;
}

export interface KnowledgeSearchResult {
  query: string;
  total: number;
  /** 当前为本地混合检索（词法 + 特征哈希向量），后续可替换为外部 embedding */
  ragMode: string;
  hits: KnowledgeSearchHit[];
}

interface ApiKnowledgeSearchHit {
  node_id: string;
  node_key?: string | null;
  title: string;
  category: NodeCategory;
  difficulty: number;
  source_url: string | null;
  snippet: string;
  chunk_id?: string | null;
  section?: string | null;
  offset_start?: number | null;
  offset_end?: number | null;
  quote?: string | null;
  score: number;
  rerank_score?: number | null;
}

interface ApiKnowledgeSearchResult {
  query: string;
  total: number;
  rag_mode: string;
  hits: ApiKnowledgeSearchHit[];
}

export async function searchKnowledge(q: string, limit = 8): Promise<KnowledgeSearchResult> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  const response = await apiFetch(`${API_BASE}/api/knowledge/search?${params.toString()}`);
  if (!response.ok) {
    throw new Error(`GET /api/knowledge/search failed: ${response.status}`);
  }
  const data = (await response.json()) as ApiKnowledgeSearchResult;
  return {
    query: data.query,
    total: data.total,
    ragMode: data.rag_mode,
    hits: data.hits.map((hit) => ({
      nodeId: hit.node_id,
      nodeKey: hit.node_key ?? undefined,
      title: hit.title,
      category: hit.category,
      difficulty: hit.difficulty,
      sourceUrl: hit.source_url ?? undefined,
      snippet: hit.snippet,
      chunkId: hit.chunk_id ?? undefined,
      section: hit.section ?? undefined,
      offsetStart: hit.offset_start ?? undefined,
      offsetEnd: hit.offset_end ?? undefined,
      quote: hit.quote ?? undefined,
      score: hit.score,
      rerankScore: hit.rerank_score ?? undefined,
    })),
  };
}

/* ------------------------ 现象 ↔ 原因 ↔ 处置 双向链接 ------------------------ */

/** 当前节点在故障排查链里的角色 */
export type KnowledgeLinkRole = 'SYMPTOM' | 'CAUSE' | 'ACTION';

export interface KnowledgeLinkedNode {
  nodeId: string;
  title: string;
  category: NodeCategory;
  difficulty: number;
  /** 1 为直接关系，2 为经原因中转（现象看到处置、处置反查现象） */
  hops: number;
}

export interface KnowledgeLinks {
  nodeId: string;
  roles: KnowledgeLinkRole[];
  symptoms: KnowledgeLinkedNode[];
  causes: KnowledgeLinkedNode[];
  actions: KnowledgeLinkedNode[];
  /** 原理类知识点：只做「相关」，不参与现象 / 原因 / 处置 的角色判定 */
  related: KnowledgeLinkedNode[];
}

interface ApiKnowledgeLinkedNode {
  id: string;
  title: string;
  category: NodeCategory;
  difficulty: number;
  hops: number;
}

interface ApiKnowledgeLinks {
  node_id: string;
  roles: KnowledgeLinkRole[];
  symptoms: ApiKnowledgeLinkedNode[];
  causes: ApiKnowledgeLinkedNode[];
  actions: ApiKnowledgeLinkedNode[];
  related: ApiKnowledgeLinkedNode[];
}

const toLinkedNode = (item: ApiKnowledgeLinkedNode): KnowledgeLinkedNode => ({
  nodeId: item.id,
  title: item.title,
  category: item.category,
  difficulty: item.difficulty,
  hops: item.hops,
});

export async function fetchKnowledgeLinks(nodeId: string): Promise<KnowledgeLinks> {
  const response = await apiFetch(
    `${API_BASE}/api/knowledge/${encodeURIComponent(nodeId)}/links`,
  );
  if (!response.ok) {
    throw new Error(`GET /api/knowledge/{id}/links failed: ${response.status}`);
  }
  const data = (await response.json()) as ApiKnowledgeLinks;
  return {
    nodeId: data.node_id,
    roles: data.roles,
    symptoms: data.symptoms.map(toLinkedNode),
    causes: data.causes.map(toLinkedNode),
    actions: data.actions.map(toLinkedNode),
    related: data.related.map(toLinkedNode),
  };
}

/* ------------------------------ 排查链总览 ------------------------------ */

export interface KnowledgeChainNode {
  id: string;
  title: string;
  category: NodeCategory;
  difficulty: number;
}

export interface KnowledgeChainCause extends KnowledgeChainNode {
  actions: KnowledgeChainNode[];
}

export interface KnowledgeChain {
  id: string;
  symptom: KnowledgeChainNode;
  causes: KnowledgeChainCause[];
}

interface ApiKnowledgeChains {
  total: number;
  chains: {
    id: string;
    symptom: KnowledgeChainNode;
    causes: KnowledgeChainCause[];
  }[];
}

export async function fetchKnowledgeChains(): Promise<KnowledgeChain[]> {
  const response = await apiFetch(`${API_BASE}/api/knowledge/link-chains`);
  if (!response.ok) {
    throw new Error(`GET /api/knowledge/link-chains failed: ${response.status}`);
  }
  const data = (await response.json()) as ApiKnowledgeChains;
  return data.chains;
}
