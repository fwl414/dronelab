"""Boss 战：跨分类综合测验的抽题与判卷。

题目来自已发布知识点的随堂题，答案只留在服务端；
Boss 通过状态记录在黑匣子的 BOSS_CLEAR 里，刷新后可还原。
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import KnowledgeNode, Quiz

BOSS_ID = "boss_link_master"
BOSS_SESSION_ID = "boss"
BOSS_ATTEMPT_ACTION = "BOSS_ATTEMPT"
BOSS_CLEAR_ACTION = "BOSS_CLEAR"
BOSS_PASS_LINE = 80
BOSS_XP_PER_CORRECT = 10
BOSS_CLEAR_BONUS_XP = 40
QUESTIONS_PER_CATEGORY = 2
CATEGORIES = ("HARDWARE", "PROTOCOL", "CODE")

CATEGORY_LABELS = {
    "HARDWARE": "硬件认知",
    "PROTOCOL": "协议与链路",
    "CODE": "软件与参数",
}


def pick_questions(db: Session) -> list[Quiz]:
    """每个分类取难度最高的两道已发布随堂题，保证 Boss 是多线综合考。"""
    picked: list[Quiz] = []
    for category in CATEGORIES:
        rows = list(
            db.scalars(
                select(Quiz)
                .join(KnowledgeNode, Quiz.node_id == KnowledgeNode.id)
                .where(
                    KnowledgeNode.status == "PUBLISHED",
                    KnowledgeNode.category == category,
                )
                .options(selectinload(Quiz.node))
                .order_by(KnowledgeNode.difficulty.desc(), Quiz.id)
                .limit(QUESTIONS_PER_CATEGORY)
            )
        )
        picked.extend(rows)

    if not picked:
        return []

    # 分类题量不足时，用其他已发布题补足，避免 Boss 题数忽多忽少
    target = QUESTIONS_PER_CATEGORY * len(CATEGORIES)
    if len(picked) < target:
        chosen = {quiz.id for quiz in picked}
        extra = list(
            db.scalars(
                select(Quiz)
                .join(KnowledgeNode, Quiz.node_id == KnowledgeNode.id)
                .where(KnowledgeNode.status == "PUBLISHED")
                .options(selectinload(Quiz.node))
                .order_by(KnowledgeNode.difficulty.desc(), Quiz.id)
            )
        )
        for quiz in extra:
            if len(picked) >= target:
                break
            if quiz.id not in chosen:
                picked.append(quiz)
                chosen.add(quiz.id)

    return picked[:target]


def boss_profile() -> dict:
    return {
        "id": BOSS_ID,
        "name": "链路总师",
        "subtitle": "硬件 / 协议 / 参数三线综合测验",
        "description": (
            "把散落在三个分类里的关键知识串起来：串口与供电、MAVLink 转发链路、"
            "PX4 参数与日志。答对 80% 以上判定通关。"
        ),
        "pass_line": BOSS_PASS_LINE,
        "xp_per_correct": BOSS_XP_PER_CORRECT,
        "clear_bonus_xp": BOSS_CLEAR_BONUS_XP,
    }


def question_payload(quiz: Quiz) -> dict:
    node = quiz.node
    return {
        "quiz_id": quiz.id,
        "node_id": quiz.node_id,
        "node_title": node.title if node else quiz.node_id,
        "category": node.category if node else "UNKNOWN",
        "category_label": CATEGORY_LABELS.get(node.category, "未分类") if node else "未分类",
        "difficulty": node.difficulty if node else 1,
        "question": quiz.question,
        "options": quiz.options,
    }


def boss_state(db: Session, user_id: str) -> dict:
    from app.models import ActionLog

    logs = list(
        db.scalars(
            select(ActionLog).where(
                ActionLog.user_id == user_id,
                ActionLog.action_type.in_([BOSS_ATTEMPT_ACTION, BOSS_CLEAR_ACTION]),
            )
        )
    )
    attempts = [
        log
        for log in logs
        if log.action_type == BOSS_ATTEMPT_ACTION
        and (log.payload or {}).get("bossId") == BOSS_ID
    ]
    clears = [
        log
        for log in logs
        if log.action_type == BOSS_CLEAR_ACTION and (log.payload or {}).get("bossId") == BOSS_ID
    ]
    best = max((int((log.payload or {}).get("score", 0)) for log in attempts), default=0)
    return {
        "defeated": bool(clears),
        "attempts": len(attempts),
        "best_score": best,
        "cleared_at": min((log.timestamp for log in clears), default=None),
    }


def judge_attempt(quizzes: list[Quiz], answers: list[dict]) -> tuple[list[dict], int]:
    """按 quiz_id 对答案，返回逐题结果与正确数。"""
    by_id = {quiz.id: quiz for quiz in quizzes}
    details: list[dict] = []
    correct_count = 0
    for answer in answers:
        quiz = by_id.get(answer["quiz_id"])
        if quiz is None:
            continue
        selected = answer["selected_index"]
        correct = selected == quiz.answer_index
        if correct:
            correct_count += 1
        details.append(
            {
                "quiz_id": quiz.id,
                "question": quiz.question,
                "selected_index": selected,
                "answer_index": quiz.answer_index,
                "correct": correct,
                "explanation": quiz.explanation,
            }
        )
    return details, correct_count
