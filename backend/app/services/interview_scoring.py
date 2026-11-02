"""面试回答的规则评分与报告生成。

设计文档 4.6/4.11 要求：LLM 不可用时走规则评分兜底——关键词命中率 × 100，封顶 70 分，
并在报告里标注“依据不足/规则评分”。本模块只做可解释的规则计算，不伪造 LLM 结论。
"""

from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import InterviewQuestion, InterviewSession
from app.services.knowledge_search import RAG_MODE_EMBEDDING, RAG_MODE_LOCAL

# 降级评分的硬上限（设计文档 4.11）
MAX_RULE_SCORE = 70
# 单题最多追问次数（设计文档 4.2 允许 ≤2）
MAX_FOLLOW_UPS = 2
# 维度权重（设计文档 4.7）
WEIGHTS = {"knowledge": 0.50, "logic": 0.25, "expression": 0.15, "depth": 0.10}
# 表达逻辑的顺序连接词
CONNECTIVES = ("首先", "先", "其次", "再", "然后", "接着", "最后")

GRADE_BANDS = ((85, "优秀"), (70, "良好"), (60, "合格"))


@dataclass
class Evaluation:
    score: int
    dimensions: dict[str, float]
    hits: list[str] = field(default_factory=list)
    misses: list[str] = field(default_factory=list)
    feedback: str = ""
    follow_up: str | None = None
    sources: list[str] = field(default_factory=list)
    evidence: list[dict] = field(default_factory=list)
    low_evidence: bool = False
    off_topic: bool = False
    mode: str = "rule"


def _normalize(text: str) -> str:
    """去掉空白并转小写，避免“霍 尔 传 感 器”这类分隔写法漏判。"""
    return "".join(text.lower().split())


def _dimensions(question: InterviewQuestion, answer: str, hits: list[str]) -> dict[str, float]:
    keywords = question.rubric_keywords or []
    hit_rate = len(hits) / len(keywords) if keywords else 0.0
    length = len(answer.strip())

    used = {word for word in CONNECTIVES if word in answer}
    # 逻辑：顺序连接词覆盖 3 个即满分，再辅以展开长度
    logic = 0.7 * min(len(used), 3) / 3 + 0.3 * min(length / 120, 1.0)

    # 表达：过短的答案直接降档，40–600 字视为表达完整
    if length < 20:
        expression = 0.30
    elif length < 40:
        expression = 0.55
    elif length <= 600:
        expression = 0.85
    else:
        expression = 0.70
    if answer.count("。") + answer.count("；") >= 2:
        expression = min(1.0, expression + 0.10)

    # 深度：关键词覆盖率 + 是否展开到 300 字
    depth = 0.6 * hit_rate + 0.4 * min(length / 300, 1.0)

    return {
        "knowledge": round(hit_rate, 3),
        "logic": round(min(logic, 1.0), 3),
        "expression": round(min(expression, 1.0), 3),
        "depth": round(min(depth, 1.0), 3),
    }


def evaluate_answer(
    question: InterviewQuestion,
    answer: str,
    *,
    follow_up_count: int = 0,
    evidence: list[dict] | None = None,
    low_evidence: bool = False,
) -> Evaluation:
    """对一条回答做规则评分，并给出可解释的命中/缺失与追问建议。

    evidence / low_evidence 来自 RAG 召回（4.5）；没有 LLM 时只做展示与置信度提示，
    评分本身仍是可解释的规则分，不伪造模型结论。
    """
    text = answer.strip()
    normalized = _normalize(text)
    keywords = question.rubric_keywords or []
    hits = [word for word in keywords if _normalize(word) in normalized]
    misses = [word for word in keywords if word not in hits]

    dimensions = _dimensions(question, text, hits)
    weighted = sum(WEIGHTS[name] * dimensions[name] for name in WEIGHTS)
    score = min(MAX_RULE_SCORE, round(weighted * 100))
    off_topic = not hits and len(text) < 40
    if off_topic:
        score = min(score, 40)

    if off_topic:
        feedback = "回答未命中评分关键词，且篇幅过短；先澄清题目要问的原理，再按步骤补充。"
    elif misses:
        feedback = (
            f"已覆盖：{'、'.join(hits) or '无'}；还缺：{'、'.join(misses)}。"
            "规则评分只统计关键词与表达特征，上限 70 分。"
        )
    else:
        feedback = f"覆盖了全部评分关键词：{'、'.join(hits)}。规则评分仍按降级上限计 70 分。"
    if low_evidence:
        feedback += " 本地知识库未检索到高相关依据，评分置信度较低。"

    follow_up = None
    seeds = question.follow_up_seeds or []
    if misses and seeds and follow_up_count < MAX_FOLLOW_UPS:
        follow_up = seeds[min(follow_up_count, len(seeds) - 1)]

    evidence = evidence or []
    sources = [
        url
        for url in [
            question.source_url,
            question.node.source_url if question.node else None,
            *(item.get("source_url") for item in evidence),
        ]
        if url
    ]
    sources = list(dict.fromkeys(sources))

    return Evaluation(
        score=score,
        dimensions=dimensions,
        hits=hits,
        misses=misses,
        feedback=feedback,
        follow_up=follow_up,
        sources=sources,
        evidence=evidence,
        low_evidence=low_evidence,
        off_topic=off_topic,
    )


def _grade(score: float) -> str:
    for threshold, label in GRADE_BANDS:
        if score >= threshold:
            return label
    return "待提升"


def _difficulty_weight(difficulty: int) -> float:
    if difficulty >= 4:
        return 1.2
    if difficulty <= 2:
        return 0.8
    return 1.0


def build_report(db: Session, session: InterviewSession) -> dict:
    """从会话 turns 汇总报告；只统计已作答的题目，不做任何虚构。"""
    questions = {
        question.id: question
        for question in db.scalars(
            select(InterviewQuestion)
            .where(InterviewQuestion.id.in_(session.question_ids))
            .options(selectinload(InterviewQuestion.node))
        )
    }

    per_question: list[dict] = []
    dimension_totals = {name: 0.0 for name in WEIGHTS}
    weight_total = 0.0
    score_total = 0.0
    weak_nodes: dict[str, dict] = {}
    low_evidence_count = 0
    skipped_questions: list[dict] = []

    for turn in session.turns:
        question = questions.get(turn["question_id"])
        if question is None or turn.get("score") is None:
            # 跳过题不参与加权，但要在报告里如实列出
            if turn.get("status") == "SKIPPED":
                skipped_questions.append(
                    {
                        "questionId": turn["question_id"],
                        "question": turn.get("question", ""),
                        "skipReason": turn.get("skip_reason"),
                        "skippedAt": turn.get("skipped_at"),
                    }
                )
            continue
        weight = _difficulty_weight(question.difficulty)
        score_total += float(turn["score"]) * weight
        weight_total += weight
        dimensions = turn.get("dimensions") or {}
        for name in WEIGHTS:
            dimension_totals[name] += float(dimensions.get(name, 0.0)) * weight

        per_question.append(
            {
                "questionId": question.id,
                "question": question.question,
                "answer": turn["answer"],
                "score": turn["score"],
                "hits": turn.get("hits", []),
                "misses": turn.get("misses", []),
                "feedback": turn.get("feedback"),
                "sources": turn.get("sources", []),
                "evidence": turn.get("evidence", []),
                "lowEvidence": turn.get("low_evidence", False),
                "followUpAnswers": turn.get("follow_up_answers", []),
                "dimension": question.dimension,
            }
        )
        if turn.get("low_evidence"):
            low_evidence_count += 1

        if turn["score"] < 60 and question.node is not None:
            weak_nodes.setdefault(
                question.node.id,
                {
                    "nodeId": question.node.id,
                    "title": question.node.title,
                    "category": question.node.category,
                    "score": turn["score"],
                },
            )

    total_score = round(score_total / weight_total) if weight_total else 0
    dimensions = {
        name: round(dimension_totals[name] / weight_total, 3) if weight_total else 0.0
        for name in WEIGHTS
    }
    recommendations = [
        f"复习「{node['title']}」，并完成 3 道相关随堂题" for node in weak_nodes.values()
    ]

    # 按实际评分来源标注模式：全部 LLM / 全部规则 / 两者混合，避免把降级说成 LLM 结论
    modes = {
        turn.get("mode") or "rule"
        for turn in session.turns
        if turn.get("score") is not None
    }
    if modes == {"llm"}:
        scoring_mode, degraded = "llm", False
        scoring_note = (
            "本次全部题目由 LLM 按评分关键词与知识库依据打分（0–100 分）；"
            "检索为本地混合检索（词法 + 向量），依据不足的题目会标注低置信度。"
        )
    elif "llm" in modes:
        scoring_mode, degraded = "hybrid", True
        scoring_note = (
            "部分题目 LLM 评分不可用，已降级为规则评分（关键词命中率 × 100，封顶 70 分）；"
            "本报告为 LLM + 规则混合模式。"
        )
    else:
        scoring_mode, degraded = "rule", True
        scoring_note = (
            "未接入 LLM/向量库，本次为规则评分 + 本地混合检索（词法 + 向量）：关键词命中率 × 100，"
            "封顶 70 分；检索依据不足的题目会标注低置信度。"
        )

    # 只要有一题真实走通了外部 embedding，就如实标注；否则按本地混合检索
    turn_rag_modes = {turn.get("rag_mode") for turn in session.turns if turn.get("rag_mode")}
    rag_mode = RAG_MODE_EMBEDDING if RAG_MODE_EMBEDDING in turn_rag_modes else RAG_MODE_LOCAL

    return {
        "sessionId": session.id,
        "jobRole": session.job_role,
        "status": session.status,
        "totalScore": total_score,
        "grade": _grade(total_score),
        "dimensions": dimensions,
        "perQuestion": per_question,
        "weakNodes": list(weak_nodes.values()),
        "recommendations": recommendations,
        "degraded": degraded,
        "scoringMode": scoring_mode,
        "ragMode": rag_mode,
        "lowEvidenceCount": low_evidence_count,
        "skippedCount": len(skipped_questions),
        "skippedQuestions": skipped_questions,
        "scoringNote": scoring_note,
        "finishedAt": session.finished_at,
    }
