"""AI 导师（设计文档 4.5 / 进阶模块）：先检索知识库，再决定是否交给大模型作答。

约束：
- 检索复用 knowledge_search 的本地词法 RAG，只召回 PUBLISHED 节点；
- 未配置 LLM API Key 时降级为“知识库原文摘录”，绝不伪造模型结论；
- 模型只允许依据注入的片段回答，片段不足时直接说明缺少依据；
- 检索分数低于阈值时返回 low_evidence，前端明确标注“依据不足”。
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.llm import LLMClient, LLMError, LLMUnavailable
from app.models import KnowledgeNode
from app.services.knowledge_links import troubleshooting_for
from app.services.knowledge_search import RAG_SCORE_THRESHOLD, search_knowledge

MENTOR_ACTION_TYPE = "MENTOR_ASK"
MENTOR_SESSION_ID = "s_mentor"
CITATION_LIMIT = 5
# 本地检索兜底时按字符切块推流，让前端仍能渐进渲染
STREAM_CHUNK_CHARS = 24

_FALLBACK_SUGGESTIONS = (
    "串口 TX/RX 为什么必须交叉？",
    "MAVLink 心跳包有什么用？",
    "mavlink-router 如何把串口数据转发到 UDP 14550？",
)

# 学员提问里的口语化虚词会稀释检索覆盖率（例如“为什么/怎么/请问”），
# 在检索前剔除，避免真正的技术词被通用措辞拉低分数。
_QUESTION_FILLERS = re.compile(
    r"(请问|我想问|想问|为什么|为啥|怎么|怎样|如何|是什么|什么是|有哪些|哪些|吗|呢|吧|呀)"
)

_SYSTEM_PROMPT = """你是无人机全栈学习系统 DFSILS 的技术导师。
要求：
1. 只能依据【知识库片段】作答，禁止编造型号、参数、结论。
2. 回答控制在 200 字以内，先给结论，再给依据。
3. 引用片段时用 [1][2] 标注编号。
4. 片段不足以回答时，直接说明“知识库依据不足”，并指出还缺什么。
5. 全程使用中文。"""


def _published_titles(db: Session, limit: int = 4) -> list[str]:
    nodes = list(
        db.scalars(
            select(KnowledgeNode)
            .where(KnowledgeNode.status == "PUBLISHED")
            .order_by(KnowledgeNode.difficulty, KnowledgeNode.id)
            .limit(limit)
        )
    )
    return [node.title for node in nodes]


def suggestions(db: Session) -> list[str]:
    """用已发布知识点标题做示例提问；题库为空时给出通用问题。"""
    titles = _published_titles(db)
    if not titles:
        return list(_FALLBACK_SUGGESTIONS)
    return [f"《{title}》讲的是什么？" for title in titles]


def _citations(hits: list[dict]) -> list[dict]:
    return [
        {
            "node_id": hit["node_id"],
            "node_key": hit.get("node_key"),
            "title": hit["title"],
            "category": hit["category"],
            "snippet": hit["snippet"],
            "source_url": hit["source_url"],
            # 片段级引用：章节与字符偏移让前端能定位到原文位置
            "chunk_id": hit.get("chunk_id"),
            "section": hit.get("section"),
            "offset_start": hit.get("offset_start"),
            "offset_end": hit.get("offset_end"),
            "quote": hit.get("quote"),
            "score": hit["score"],
            "rerank_score": hit.get("rerank_score"),
        }
        for hit in hits[:CITATION_LIMIT]
    ]


def _retrieval_answer(hits: list[dict]) -> str:
    if not hits:
        return (
            "知识库里暂时没有能支撑这个问题的已发布内容。"
            "可以换个更具体的关键词，或到知识库直接搜索。"
        )
    lines = [f"- 《{hit['title']}》：{hit['snippet']}" for hit in hits[:2]]
    return "当前未接入大模型，先给出知识库中的原文依据：\n" + "\n".join(lines)


def _build_messages(question: str, hits: list[dict]) -> list[dict[str, str]]:
    fragments = "\n".join(
        f"[{index}] 《{hit['title']}》 {hit['snippet']}"
        for index, hit in enumerate(hits[:CITATION_LIMIT], start=1)
    )
    return [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {
            "role": "user",
            "content": f"学员问题：{question}\n\n知识库片段：\n{fragments}",
        },
    ]


def _chunk_text(text: str, size: int = STREAM_CHUNK_CHARS) -> Iterator[str]:
    for index in range(0, len(text), size):
        yield text[index : index + size]


def stream_answer(
    db: Session,
    question: str,
    *,
    client: Any | None = None,
) -> Iterator[tuple[str, dict]]:
    """流式作答：先推 meta（引用/依据状态），再推 delta，最后 done。

    - 配置了 LLM 且依据充足时逐块转发模型输出；
    - 未配置或模型失败时，把知识库原文摘录切块推送，绝不让前端空等；
    - `client` 仅用于测试注入，需提供 enabled 属性与 chat_stream()。
    """
    hits = search_knowledge(db, _clean_question(question), limit=CITATION_LIMIT)
    relevant = [hit for hit in hits if hit["score"] >= RAG_SCORE_THRESHOLD]
    citations = _citations(relevant)
    low_evidence = not relevant
    llm_client = client if client is not None else LLMClient()
    llm_enabled = bool(getattr(llm_client, "enabled", False))
    # 首条引用若挂在排查链上，一并给出「现象 → 原因 → 处置」，前端可直接跳转
    troubleshooting = troubleshooting_for(db, relevant[0]["node_id"]) if relevant else None

    channel = "llm" if (relevant and llm_enabled and hasattr(llm_client, "chat_stream")) else "retrieval"
    yield (
        "meta",
        {
            "question": question,
            "mode": channel,
            "citations": citations,
            "low_evidence": low_evidence,
            "suggestions": suggestions(db),
            "llm_enabled": llm_enabled,
            "troubleshooting": troubleshooting,
        },
    )

    parts: list[str] = []
    fallback = _retrieval_answer(relevant)
    degraded = False
    if channel == "llm":
        try:
            for chunk in llm_client.chat_stream(
                _build_messages(question, relevant), temperature=0.3
            ):
                if not chunk:
                    continue
                parts.append(chunk)
                yield ("delta", {"text": chunk})
        except (LLMUnavailable, LLMError) as exc:
            print(f"AI 导师流式调用失败，回退到知识库摘录：{exc}")
            degraded = True
            if parts:
                # 已经推出去的内容无法撤回，保留半截回答并如实标记降级
                channel = "llm"
            else:
                channel = "retrieval"

    if not parts or not "".join(parts).strip():
        parts.clear()
        if channel == "llm":
            # 模型只回了空白，等价于没有可用回答
            degraded = True
            channel = "retrieval"
        for piece in _chunk_text(fallback):
            parts.append(piece)
            yield ("delta", {"text": piece})

    answer = "".join(parts).strip()
    yield (
        "done",
        {
            "question": question,
            "answer": answer,
            "mode": channel,
            "citations": citations,
            "low_evidence": low_evidence,
            "suggestions": suggestions(db),
            "llm_enabled": llm_enabled,
            "degraded": degraded,
            "troubleshooting": troubleshooting,
        },
    )


def _clean_question(question: str) -> str:
    cleaned = re.sub(r"\s+", " ", _QUESTION_FILLERS.sub(" ", question)).strip()
    return cleaned or question


def answer_question(
    db: Session,
    question: str,
    *,
    client: Any | None = None,
) -> dict:
    """返回 {answer, mode, citations, low_evidence, suggestions, llm_enabled}。

    client 只用于测试注入，需提供 enabled 属性与 chat() 方法。
    """
    hits = search_knowledge(db, _clean_question(question), limit=CITATION_LIMIT)
    # 只把达到依据阈值的片段作为引用，避免答 UART 却带出 GPS 之类的弱相关节点
    relevant = [hit for hit in hits if hit["score"] >= RAG_SCORE_THRESHOLD]
    citations = _citations(relevant)
    low_evidence = not relevant

    llm_client = client if client is not None else LLMClient()
    mode = "retrieval"
    answer = _retrieval_answer(relevant)
    troubleshooting = troubleshooting_for(db, relevant[0]["node_id"]) if relevant else None

    if relevant and getattr(llm_client, "enabled", False):
        try:
            content = llm_client.chat(_build_messages(question, relevant), temperature=0.3)
        except (LLMUnavailable, LLMError) as exc:
            # 设计文档 4.11：模型不可用时保留检索结果，不把失败抛给学员
            print(f"AI 导师调用失败，回退到知识库摘录：{exc}")
        else:
            if isinstance(content, str) and content.strip():
                answer = content.strip()
                mode = "llm"

    return {
        "answer": answer,
        "mode": mode,
        "citations": citations,
        "low_evidence": low_evidence,
        "suggestions": suggestions(db),
        "llm_enabled": bool(getattr(llm_client, "enabled", False)),
        "troubleshooting": troubleshooting,
    }
