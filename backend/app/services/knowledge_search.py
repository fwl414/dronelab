"""知识检索与面试 RAG 证据召回（设计文档 4.5 / 5.1）。

检索链路分为三层：
- 切块与词法通道：按段落切块并记录 Markdown 字符偏移、所属章节；以
  rubricKeywords 作为检索锚点计算 0–1 覆盖率，题目模板措辞不参与分母；
- 向量通道：配置了 `DFSILS_EMBEDDING_API_KEY` 时调用 OpenAI 兼容
  `/embeddings`，否则回退到本地 TF-IDF 特征哈希（EMBED_DIM 维、L2 归一化）。
  外部服务失败时自动降级为纯词法排序，绝不伪造向量结果；
- 二阶段重排：先用词法 + 向量混合分排序，再叠加查询词密度与章节/标题命中，
  让“同一节点中更贴题的那一段”排在前面；
- 引用回溯：每个片段带 chunk_id、章节、字符偏移与短引用，前端可据此定位原文。

只检索 PUBLISHED 知识点，返回片段与来源链接，不生成任何模型结论。
"""

from __future__ import annotations

import hashlib
import math
import re
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import KnowledgeNode
from app.services.embeddings import (
    EmbeddingClient,
    EmbeddingError,
    EmbeddingUnavailable,
)

# 设计文档 4.5：检索命中分数低于该阈值时标记依据不足
RAG_SCORE_THRESHOLD = 0.45
# 单段注入的字符上限，避免片段过长
SNIPPET_CHARS = 150
# 引用短句的字符上限，比 snippet 更短，便于在气泡里定位
QUOTE_CHARS = 90
# 引用回溯时展示的前后文范围（原始 Markdown 字符数）
CONTEXT_CHARS = 200
# 检索块按设计文档 2.5 的粒度，避免一段一题导致上下文过碎
CHUNK_CHARS = 900
CHUNK_OVERLAP = 120
# 向量通道的特征哈希维度与融合权重（词法为主、向量补充语义相近的召回）
EMBED_DIM = 512
HYBRID_LEXICAL_WEIGHT = 0.65
HYBRID_VECTOR_WEIGHT = 0.35
# 二阶段重排权重：混合分仍是主体，密度与章节只做同档内的微调
RERANK_BASE_WEIGHT = 0.70
RERANK_DENSITY_WEIGHT = 0.20
RERANK_SECTION_WEIGHT = 0.10
# 对外标注的检索模式：未配置 embedding 时为 hybrid（词法 + 本地向量）
RAG_MODE_LOCAL = "hybrid"
RAG_MODE_EMBEDDING = "hybrid+embedding"

_ASCII_TOKEN = re.compile(r"[a-z0-9][a-z0-9\-_.]*")
_CJK_RUN = re.compile(r"[\u4e00-\u9fff]+")
_HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*$")
_PARAGRAPH = re.compile(r"[^\n]+(?:\n[^\n]+)*")
_STOP_WORDS = {
    "the", "and", "for", "with", "this", "that", "from", "into", "are", "was", "were",
    "has", "have", "not", "you", "can", "will", "use", "using", "used", "its", "their",
    "there", "then", "than", "when", "what", "which", "how", "why", "all", "any", "but",
}
_CJK_STOP_CHARS = set("的了和是在与及或为对把被从到而也都就还又很更最")


def tokenize(text: str) -> list[str]:
    """英文按词、中文按二元切分，保证中英混排也能命中。"""
    lowered = text.lower()
    tokens = [
        token
        for token in _ASCII_TOKEN.findall(lowered)
        if len(token) >= 2 and token not in _STOP_WORDS
    ]
    for run in _CJK_RUN.findall(lowered):
        if len(run) == 1:
            if run not in _CJK_STOP_CHARS:
                tokens.append(run)
            continue
        tokens.extend(
            run[index : index + 2]
            for index in range(len(run) - 1)
            if not set(run[index : index + 2]) <= _CJK_STOP_CHARS
        )
    return tokens


def _plain(text: str) -> str:
    """去掉 Markdown 标记，便于展示片段。"""
    return (
        text.replace("**", "")
        .replace("`", "")
        .replace("|", " ")
        .replace("#", "")
        .strip()
    )


@dataclass(frozen=True)
class _Chunk:
    """一个检索片段及其在 content_markdown 中的位置。"""

    text: str
    start: int
    end: int
    section: str


def _section_at(headings: list[tuple[int, str]], offset: int) -> str:
    """取偏移之前最近的 Markdown 标题作为所属章节。"""
    title = ""
    for start, name in headings:
        if start > offset:
            break
        title = name
    return title


def _split_chunks(markdown: str) -> list[_Chunk]:
    """把相邻段落累积成不超过 CHUNK_CHARS 的检索块，超长段落滑动切分。

    与旧实现的区别是保留每块的原始字符偏移和所属章节，引用回溯与前端定位
    都依赖这两个信息；纯标题行只更新章节，不单独成块。
    """
    if not markdown:
        return []

    headings = [
        (match.start(), _plain(match.group(2)))
        for match in re.finditer(r"^(#{1,6})\s+(.+?)\s*$", markdown, re.MULTILINE)
    ]

    chunks: list[_Chunk] = []
    buffer_start = -1
    buffer_end = -1
    buffer_section = ""

    for match in _PARAGRAPH.finditer(markdown):
        raw = match.group()
        stripped = raw.strip()
        if not stripped:
            continue
        start = match.start() + len(raw) - len(raw.lstrip())
        end = start + len(stripped)

        # 标题只作为章节锚点，不混进片段正文
        if _HEADING.match(stripped):
            continue

        section = _section_at(headings, start)
        if len(stripped) > CHUNK_CHARS:
            if buffer_start >= 0:
                chunks.append(
                    _Chunk(markdown[buffer_start:buffer_end], buffer_start, buffer_end, buffer_section)
                )
                buffer_start = -1
            offset = 0
            while offset < len(stripped):
                piece_end = min(offset + CHUNK_CHARS, len(stripped))
                chunks.append(
                    _Chunk(
                        stripped[offset:piece_end],
                        start + offset,
                        start + piece_end,
                        section,
                    )
                )
                if piece_end >= len(stripped):
                    break
                offset += CHUNK_CHARS - CHUNK_OVERLAP
            continue

        if buffer_start < 0:
            buffer_start, buffer_end, buffer_section = start, end, section
        elif end - buffer_start <= CHUNK_CHARS:
            buffer_end = end
        else:
            chunks.append(
                _Chunk(markdown[buffer_start:buffer_end], buffer_start, buffer_end, buffer_section)
            )
            buffer_start, buffer_end, buffer_section = start, end, section

    if buffer_start >= 0:
        chunks.append(
            _Chunk(markdown[buffer_start:buffer_end], buffer_start, buffer_end, buffer_section)
        )
    return chunks


def _chunk_id(node: KnowledgeNode, start: int, text: str) -> str:
    """稳定的片段 ID：节点 + 偏移 + 片段前缀，内容变更后自然失效。"""
    digest = hashlib.blake2b(
        f"{node.id}:{start}:{text[:64]}".encode("utf-8"), digest_size=10
    ).hexdigest()
    return f"ck_{digest}"


@dataclass
class _Document:
    node: KnowledgeNode
    text: str
    counts: Counter[str]
    length: int
    vector: tuple[float, ...]
    chunk_id: str
    start: int
    end: int
    section: str


@dataclass
class _Corpus:
    """一次检索的语料快照：切块文档、全语料 IDF 与向量来源。"""

    documents: list[_Document]
    idf: dict[str, float]
    vector_mode: str = RAG_MODE_LOCAL
    embedder: EmbeddingClient | None = None
    vector_ready: bool = True
    embedding_error: str | None = None

    @property
    def mode(self) -> str:
        """实际生效的检索模式；外部向量失败时如实回退为本地混合检索。"""
        if self.vector_mode == RAG_MODE_EMBEDDING and self.vector_ready:
            return RAG_MODE_EMBEDDING
        return RAG_MODE_LOCAL

    def query_vector(self, text: str) -> tuple[tuple[float, ...], bool]:
        if self.vector_mode == RAG_MODE_EMBEDDING and self.embedder is not None:
            try:
                return self.embedder.embed([text])[0], True
            except (EmbeddingUnavailable, EmbeddingError) as exc:
                # 查询侧失败不影响词法召回，本次按纯词法排序
                self.vector_ready = False
                self.embedding_error = str(exc)
                return (), False
        return _query_vector(text, self.idf), True


@dataclass
class _Scored:
    rerank: float
    hybrid: float
    score: float
    document: _Document
    core_coverage: float


@lru_cache(maxsize=8192)
def _hash_bucket(token: str) -> tuple[int, float]:
    """稳定的特征哈希桶与符号，避免 Python 内置 hash 的进程随机化。"""
    digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
    value = int.from_bytes(digest, "big")
    return value % EMBED_DIM, 1.0 if (value >> 63) & 1 else -1.0


def _vectorize(counts: Counter[str], idf: dict[str, float]) -> tuple[float, ...]:
    """TF-IDF 特征哈希 + L2 归一化，余弦相似度即点积。"""
    vector = [0.0] * EMBED_DIM
    for token, count in counts.items():
        weight = count * idf.get(token, 1.0)
        if weight <= 0:
            continue
        bucket, sign = _hash_bucket(token)
        vector[bucket] += sign * weight
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0:
        return tuple(vector)
    return tuple(value / norm for value in vector)


def _cosine(query: tuple[float, ...], document: tuple[float, ...]) -> float:
    if not query or len(query) != len(document):
        return 0.0
    return sum(left * right for left, right in zip(query, document))


def _embedding_text(node: KnowledgeNode, chunk: _Chunk) -> str:
    """把标题与章节拼进嵌入文本，让章节语义也进入向量空间。"""
    parts = [node.title]
    if chunk.section:
        parts.append(chunk.section)
    parts.append(chunk.text)
    return "\n".join(part for part in parts if part)


def _load_documents(
    db: Session,
    embedder: EmbeddingClient | None = None,
    *,
    use_embedding: bool = True,
) -> _Corpus:
    """读出 PUBLISHED 知识点并切成检索块，附带全语料 IDF 与向量。

    embedding 已配置时批量请求外部服务；任何失败都回退到本地特征哈希，
    并把失败原因留在 corpus 上，方便调用方如实标注检索模式。
    `use_embedding=False` 供引用回溯等只读场景使用，避免无谓的外部请求。
    """
    nodes = list(
        db.scalars(
            select(KnowledgeNode)
            .where(KnowledgeNode.status == "PUBLISHED")
            .order_by(KnowledgeNode.id)
        )
    )
    drafts: list[tuple[KnowledgeNode, _Chunk, Counter[str]]] = []
    for node in nodes:
        title_tokens = tokenize(node.title)
        for chunk in _split_chunks(node.content_markdown or ""):
            body_tokens = tokenize(chunk.text)
            if not body_tokens and not title_tokens:
                continue
            # 标题词重复两次，作为轻量加权
            counts = Counter(body_tokens)
            counts.update(title_tokens * 2)
            drafts.append((node, chunk, counts))

    total = len(drafts)
    doc_freq = Counter(token for _, _, counts in drafts for token in counts)
    idf = {
        token: math.log((total + 1) / (count + 1)) + 1.0
        for token, count in doc_freq.items()
    }

    vector_mode = RAG_MODE_LOCAL
    embedding_error: str | None = None
    external_vectors: list[tuple[float, ...]] | None = None
    client = embedder
    if client is None and use_embedding:
        client = EmbeddingClient()
    if client is not None and client.enabled and drafts:
        try:
            raw = client.embed([_embedding_text(node, chunk) for node, chunk, _ in drafts])
            if len(raw) != len(drafts):
                raise EmbeddingError("Embedding 响应条数与片段数不一致")
            external_vectors = list(raw)
            vector_mode = RAG_MODE_EMBEDDING
        except (EmbeddingUnavailable, EmbeddingError) as exc:
            embedding_error = str(exc)

    documents: list[_Document] = []
    for index, (node, chunk, counts) in enumerate(drafts):
        vector = (
            external_vectors[index]
            if external_vectors is not None
            else _vectorize(counts, idf)
        )
        documents.append(
            _Document(
                node=node,
                text=chunk.text,
                counts=counts,
                length=sum(counts.values()) or 1,
                vector=vector,
                chunk_id=_chunk_id(node, chunk.start, chunk.text),
                start=chunk.start,
                end=chunk.end,
                section=chunk.section,
            )
        )

    return _Corpus(
        documents=documents,
        idf=idf,
        vector_mode=vector_mode,
        embedder=embedder,
        embedding_error=embedding_error,
    )


def _query_vector(query_text: str, idf: dict[str, float]) -> tuple[float, ...]:
    return _vectorize(Counter(tokenize(query_text)), idf)


def _query_weights(query: str, core: str | None = None) -> dict[str, float]:
    """只有检索锚点参与覆盖率计算。

    题目模板里的“请解释……并说明……”属于通用措辞，混进分母会稀释真正的
    评分关键词，因此 core 存在时只统计 core（通常是 rubricKeywords）。
    """
    tokens = tokenize(core if core is not None else query)
    if not tokens:
        return {}
    return {token: 3.0 for token in tokens}


def _density(document: _Document, tokens: list[str]) -> float:
    """查询词在片段中的覆盖比例与出现频次，长片段不会因字数多而自动占优。"""
    unique = list(dict.fromkeys(tokens))
    if not unique:
        return 0.0
    matched = sum(1 for token in unique if token in document.counts)
    occurrence = sum(document.counts.get(token, 0) for token in unique)
    if occurrence == 0:
        return 0.0
    coverage = matched / len(unique)
    frequency = occurrence / (occurrence + len(unique))
    return 0.5 * coverage + 0.5 * frequency


def _section_bonus(document: _Document, tokens: list[str]) -> float:
    """章节标题或知识点标题命中查询词的比例，作为同档微调。"""
    unique = set(tokens)
    if not unique:
        return 0.0
    header_tokens = set(tokenize(f"{document.section} {document.node.title}"))
    if not header_tokens:
        return 0.0
    return sum(1 for token in unique if token in header_tokens) / len(unique)


def _score_documents(
    corpus: _Corpus,
    weights: dict[str, float],
    query_text: str,
    answer: str | None = None,
) -> list[_Scored]:
    """返回按二阶段重排后的片段列表，分数均为 0–1。

    `score` 保持原有词法语义：传入 answer 时为“关键词覆盖率 × 回答被片段
    支撑比例”的几何平均，答非所问时为 0；`hybrid` 再融合向量余弦只用于
    排序；`rerank` 在 hybrid 上叠加查询词密度与章节命中，决定最终次序。
    """
    documents = corpus.documents
    if not weights or not documents:
        return []

    query_vector, vector_ok = corpus.query_vector(query_text)
    unique_query = list(weights)
    doc_freq = Counter(
        token for document in documents for token in unique_query if token in document.counts
    )
    total_docs = len(documents)
    anchor_idf = {
        token: math.log((total_docs + 1) / (doc_freq[token] + 1)) + 1.0
        for token in unique_query
    }
    query_weight = sum(weights.values())

    support_idf: dict[str, float] | None = None
    support_total = 0.0
    if answer is not None:
        answer_tokens = list(dict.fromkeys(tokenize(answer)))
        answer_df = Counter(
            token for document in documents for token in answer_tokens if token in document.counts
        )
        eligible = {token: count for token, count in answer_df.items() if count > 0}
        if not eligible:
            # 回答里的词在知识库中完全不存在，说明没有可支撑依据
            return []
        support_idf = {
            token: math.log((total_docs + 1) / (count + 1)) + 1.0
            for token, count in eligible.items()
        }
        support_total = sum(support_idf.values())

    scored: list[_Scored] = []
    for document in documents:
        matched = [token for token in unique_query if token in document.counts]
        if not matched:
            continue
        core_coverage = sum(weights[token] for token in matched) / query_weight
        lexical = sum(
            document.counts[token] * anchor_idf[token] for token in matched
        ) / (document.length**0.5)
        score = core_coverage
        if support_idf is not None:
            supported = sum(
                support_idf[token] for token in support_idf if token in document.counts
            )
            score = math.sqrt(core_coverage * (supported / support_total))
        cosine = _cosine(query_vector, document.vector) if vector_ok else 0.0
        hybrid = HYBRID_LEXICAL_WEIGHT * score + HYBRID_VECTOR_WEIGHT * max(0.0, cosine)
        rerank = (
            RERANK_BASE_WEIGHT * hybrid
            + RERANK_DENSITY_WEIGHT * _density(document, unique_query)
            + RERANK_SECTION_WEIGHT * _section_bonus(document, unique_query)
        )
        scored.append(
            _Scored(
                rerank=rerank,
                hybrid=hybrid,
                score=score,
                document=document,
                core_coverage=core_coverage,
            )
        )
    scored.sort(key=lambda item: (item.rerank, item.hybrid, item.score), reverse=True)
    return scored


def _excerpt(text: str, query: str, limit: int) -> str:
    """截取查询词附近的一段纯文本，不带省略号。"""
    plain = _plain(text)
    lowered = plain.lower()
    positions = [lowered.find(token) for token in dict.fromkeys(tokenize(query)) if len(token) >= 2]
    positions = [position for position in positions if position >= 0]
    position = min(positions) if positions else 0
    start = max(0, position - 50)
    end = min(len(plain), start + limit)
    return plain[start:end].strip()


def _snippet(text: str, query: str) -> str:
    plain = _plain(text)
    excerpt = _excerpt(text, query, SNIPPET_CHARS)
    start = plain.find(excerpt) if excerpt else -1
    prefix = "…" if start > 0 else ""
    suffix = "…" if start >= 0 and start + len(excerpt) < len(plain) else ""
    return f"{prefix}{excerpt}{suffix}"


def _hit(document: _Document, query: str, score: float, rerank: float | None = None) -> dict:
    node = document.node
    return {
        "node_id": node.id,
        "node_key": node.node_key,
        "title": node.title,
        "category": node.category,
        "difficulty": node.difficulty,
        "source_url": node.source_url,
        "snippet": _snippet(document.text, query),
        "quote": _excerpt(document.text, query, QUOTE_CHARS),
        "chunk_id": document.chunk_id,
        "section": document.section,
        "offset_start": document.start,
        "offset_end": document.end,
        "score": round(score, 3),
        "rerank_score": round(rerank, 3) if rerank is not None else None,
    }


def _rank_hits(
    db: Session,
    query: str,
    *,
    limit: int,
    core: str | None = None,
    answer: str | None = None,
    embedder: EmbeddingClient | None = None,
) -> tuple[list[dict], str]:
    """检索并按节点去重：同一节点保留重排分最高的片段。"""
    corpus = _load_documents(db, embedder)
    scored = _score_documents(corpus, _query_weights(query, core), query, answer)

    best: dict[str, _Scored] = {}
    for item in scored:
        current = best.get(item.document.node.id)
        if current is None or item.rerank > current.rerank:
            best[item.document.node.id] = item

    ranked = sorted(best.values(), key=lambda item: item.rerank, reverse=True)
    hits = [
        _hit(item.document, query, item.score, item.rerank)
        for item in ranked[:limit]
    ]
    return hits, corpus.mode


def search_knowledge_with_mode(
    db: Session,
    query: str,
    *,
    limit: int = 8,
    core: str | None = None,
    answer: str | None = None,
    embedder: EmbeddingClient | None = None,
) -> tuple[list[dict], str]:
    """返回 (去重后的节点摘要列表, 实际检索模式)。"""
    return _rank_hits(
        db,
        query,
        limit=limit,
        core=core,
        answer=answer,
        embedder=embedder,
    )


def search_knowledge(
    db: Session,
    query: str,
    *,
    limit: int = 8,
    core: str | None = None,
    answer: str | None = None,
    embedder: EmbeddingClient | None = None,
) -> list[dict]:
    """兼容旧调用：只返回节点摘要列表。"""
    hits, _ = search_knowledge_with_mode(
        db,
        query,
        limit=limit,
        core=core,
        answer=answer,
        embedder=embedder,
    )
    return hits


def retrieve_evidence(
    db: Session,
    question_text: str,
    rubric_keywords: list[str],
    answer: str,
    *,
    limit: int = 3,
    threshold: float = RAG_SCORE_THRESHOLD,
    embedder: EmbeddingClient | None = None,
) -> tuple[list[dict], bool, str]:
    """按“评分关键词 + 题目 + 回答”召回权威片段。

    返回 (证据, 是否低依据, 本次实际检索模式)。
    """
    # 题目模板是通用措辞，检索锚点优先用 rubricKeywords
    core = " ".join(rubric_keywords) if rubric_keywords else question_text
    query = f"{question_text} {core} {answer[:200]}"
    corpus = _load_documents(db, embedder)
    scored = _score_documents(corpus, _query_weights(query, core), query, answer)

    best: dict[str, _Scored] = {}
    for item in scored:
        current = best.get(item.document.node.id)
        if current is None or item.rerank > current.rerank:
            best[item.document.node.id] = item

    ranked = sorted(best.values(), key=lambda item: item.rerank, reverse=True)
    # 阈值判断沿用校准后的词法分：依据必须同时满足关键词命中且能支撑回答
    evidence = [
        _hit(item.document, query, item.score, item.rerank)
        for item in ranked
        if item.score >= threshold and item.core_coverage >= threshold
    ][:limit]
    return evidence, not evidence, corpus.mode


def resolve_citation(db: Session, chunk_id: str) -> dict | None:
    """按 chunk_id 回溯片段：返回节点信息、章节、字符偏移与前后文。

    只扫描 PUBLISHED 节点并用本地规则重切，不触发外部 embedding 请求。
    """
    corpus = _load_documents(db, use_embedding=False)
    for document in corpus.documents:
        if document.chunk_id != chunk_id:
            continue
        node = document.node
        markdown = node.content_markdown or ""
        left = max(0, document.start - CONTEXT_CHARS)
        right = min(len(markdown), document.end + CONTEXT_CHARS)
        return {
            "chunk_id": document.chunk_id,
            "node_id": node.id,
            "node_key": node.node_key,
            "title": node.title,
            "category": node.category,
            "difficulty": node.difficulty,
            "source_url": node.source_url,
            "section": document.section,
            "offset_start": document.start,
            "offset_end": document.end,
            "quote": _plain(document.text)[:QUOTE_CHARS],
            "context": _plain(markdown[left:right]),
            "permalink": f"/api/knowledge/citations/{document.chunk_id}",
        }
    return None
