"""面试回答的 LLM 评分（设计文档 4.6 / 4.11）。

模型按“题目 + 评分关键词 + 参考答案 + 知识库依据”打分，输出固定 JSON：
score(0-100)、dimensions(0-1)、hits、misses、feedback、followUp。
任何字段缺失或类型不符都抛 LLMError，由 API 层降级为规则评分；
本模块绝不把半成品或编造内容当作 LLM 结论返回。
"""

from __future__ import annotations

from typing import Any

from app.core.llm import LLMClient, LLMError
from app.models import InterviewQuestion
from app.services.interview_scoring import (
    MAX_FOLLOW_UPS,
    Evaluation,
    _normalize,
)

SYSTEM_PROMPT = """你是无人机飞控工程师面试的评分员。严格依据题目、评分关键词与知识库依据给分：
1. 只输出 JSON 对象，不要输出解释性文字或代码块围栏。
2. score 为 0-100 的整数；回答切题、覆盖关键词且有依据时才可超过 70。
3. dimensions 四个维度均取 0-1：knowledge 知识准确、logic 逻辑结构、
   expression 表达清晰、depth 原理深度。
4. hits / misses 列出评分关键词中被覆盖与缺失的词，只能使用给定的评分关键词。
5. feedback 用中文指出优点与缺口，120 字以内。
6. followUp 仅在存在明显缺口时给一句可追问的问题，否则填 null。
7. 知识库依据为空或相关度低时不要臆造事实，可适当扣分。

输出字段：
score, dimensions{knowledge, logic, expression, depth}, hits[], misses[], feedback, followUp
"""


def _as_float(value: Any, default: float) -> float:
    if isinstance(value, bool):
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _as_str_list(value: Any, limit: int = 12) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    for item in value:
        if isinstance(item, str) and item.strip():
            result.append(item.strip()[:40])
        if len(result) >= limit:
            break
    return result


def _rubric_coverage(rubric: list[str], answer: str, llm_hits: list[str]) -> list[str]:
    """以评分关键词为准对齐覆盖情况；模型给出的同义词命中也算覆盖。"""
    normalized_answer = _normalize(answer)
    normalized_hits = [_normalize(word) for word in llm_hits if _normalize(word)]
    covered: list[str] = []
    for word in rubric:
        target = _normalize(word)
        if not target:
            continue
        if target in normalized_answer or any(
            target in hit or hit in target for hit in normalized_hits
        ):
            covered.append(word)
    return covered


def _user_prompt(question: InterviewQuestion, answer: str, evidence: list[dict]) -> str:
    keywords = "、".join(question.rubric_keywords or []) or "（无）"
    reference = question.reference_answer or "（无参考答案）"
    if evidence:
        evidence_lines = "\n".join(
            f"- [{item.get('score', 0):.2f}] {item.get('title', '')}：{item.get('snippet', '')}"
            for item in evidence
        )
    else:
        evidence_lines = "（本地知识库未检索到高相关依据）"
    return (
        f"题目：{question.question}\n"
        f"参考答案：{reference}\n"
        f"评分关键词：{keywords}\n\n"
        f"知识库依据：\n{evidence_lines}\n\n"
        f"候选人回答：\n{answer}"
    )


def _validate(
    data: dict[str, Any],
    question: InterviewQuestion,
    answer: str,
    *,
    follow_up_count: int,
    evidence: list[dict],
    low_evidence: bool,
) -> Evaluation:
    raw_score = data.get("score")
    if isinstance(raw_score, bool) or not isinstance(raw_score, (int, float, str)):
        raise LLMError("评分结果缺少数值型 score")
    try:
        score = round(_clamp(float(raw_score), 0.0, 100.0))
    except (TypeError, ValueError) as exc:
        raise LLMError("评分结果 score 不是数值") from exc

    raw_dimensions = data.get("dimensions")
    if not isinstance(raw_dimensions, dict):
        raise LLMError("评分结果缺少 dimensions 对象")
    dimensions = {
        name: round(_clamp(_as_float(raw_dimensions.get(name), score / 100), 0.0, 1.0), 3)
        for name in ("knowledge", "logic", "expression", "depth")
    }

    llm_hits = _as_str_list(data.get("hits"))
    llm_misses = _as_str_list(data.get("misses"))
    rubric = question.rubric_keywords or []
    if rubric:
        hits = _rubric_coverage(rubric, answer, llm_hits)
        misses = [word for word in rubric if word not in hits]
    else:
        hits = llm_hits[:8]
        misses = llm_misses[:8]

    feedback = data.get("feedback")
    feedback = feedback.strip()[:300] if isinstance(feedback, str) else ""

    follow_up = data.get("followUp")
    if not isinstance(follow_up, str) or not follow_up.strip():
        follow_up = None
    elif follow_up_count >= MAX_FOLLOW_UPS:
        follow_up = None
    else:
        follow_up = follow_up.strip()[:120]

    sources = [
        url
        for url in [
            question.source_url,
            question.node.source_url if question.node else None,
            *(item.get("source_url") for item in evidence),
        ]
        if url
    ]

    return Evaluation(
        score=int(score),
        dimensions=dimensions,
        hits=hits,
        misses=misses,
        feedback=feedback,
        follow_up=follow_up,
        sources=list(dict.fromkeys(sources)),
        evidence=evidence,
        low_evidence=low_evidence,
        off_topic=score <= 40 and not hits,
        mode="llm",
    )


def evaluate_with_llm(
    question: InterviewQuestion,
    answer: str,
    *,
    follow_up_count: int = 0,
    evidence: list[dict] | None = None,
    low_evidence: bool = False,
    client: LLMClient | None = None,
) -> Evaluation:
    """调用 LLM 评分；未配置 key 时抛 LLMUnavailable，由调用方降级。"""
    evidence = evidence or []
    llm = client or LLMClient()
    data = llm.chat_json(
        [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": _user_prompt(question, answer, evidence)},
        ]
    )
    return _validate(
        data,
        question,
        answer,
        follow_up_count=follow_up_count,
        evidence=evidence,
        low_evidence=low_evidence,
    )


__all__ = ["evaluate_with_llm"]
