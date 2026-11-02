"""徽章体系：全部由黑匣子与用户数据实时推导，不落额外的“已颁发”表。

这样徽章状态始终和真实行为一致，不会出现“数据回滚后徽章还亮着”的假象。
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ActionLog, InterviewSession, KnowledgeNode, Quiz, User
from app.services.boss import BOSS_CLEAR_ACTION
from app.services.terminal import TERMINAL_ACTION_TYPE
from app.services.wiring import TASKS, WIRING_ACTION_TYPE, normalize_pair


@dataclass(frozen=True)
class BadgeDef:
    code: str
    name: str
    description: str
    requirement: str
    icon: str
    target: int


BADGES: tuple[BadgeDef, ...] = (
    BadgeDef(
        code="first_light",
        name="启航",
        description="第一次在 3D 实验室点开无人机部件。",
        requirement="探索 1 个部件",
        icon="compass",
        target=1,
    ),
    BadgeDef(
        code="quiz_starter",
        name="随堂初胜",
        description="第一次答对知识点的随堂练习。",
        requirement="答对 1 道随堂题",
        icon="book",
        target=1,
    ),
    BadgeDef(
        code="wiring_master",
        name="接线闭环",
        description="把一组接线任务的引脚全部接对。",
        requirement="完成 1 个接线任务",
        icon="cable",
        target=1,
    ),
    BadgeDef(
        code="terminal_operator",
        name="终端排障",
        description="在 Mock 终端里完成串口、服务、端口与日志排查。",
        requirement="完成 3 个终端任务",
        icon="terminal",
        target=3,
    ),
    BadgeDef(
        code="interview_pass",
        name="面试通行证",
        description="任意一场模拟面试总分达到 70。",
        requirement="面试总分 ≥ 70",
        icon="briefcase",
        target=70,
    ),
    BadgeDef(
        code="boss_slayer",
        name="Boss 首杀",
        description="通过「链路总师」综合测验。",
        requirement="Boss 正确率 ≥ 80%",
        icon="swords",
        target=1,
    ),
    BadgeDef(
        code="level_five",
        name="五级工程师",
        description="累计经验达到 400 XP。",
        requirement="累计 400 XP",
        icon="star",
        target=400,
    ),
    BadgeDef(
        code="three_lines",
        name="三线贯通",
        description="硬件、协议、代码三个分类都至少答对一道随堂题。",
        requirement="三个分类各答对 1 题",
        icon="layers",
        target=3,
    ),
)


def _wiring_completed(db: Session, user_id: str) -> int:
    logs = db.scalars(
        select(ActionLog).where(
            ActionLog.user_id == user_id,
            ActionLog.action_type == WIRING_ACTION_TYPE,
        )
    ).all()
    pairs_by_task: dict[str, set[frozenset[str]]] = {}
    for log in logs:
        payload = log.payload or {}
        if payload.get("correct") is not True:
            continue
        task_id = payload.get("taskId")
        start, end = payload.get("startPort"), payload.get("endPort")
        if not task_id or not start or not end:
            continue
        pairs_by_task.setdefault(task_id, set()).add(normalize_pair((start, end)))

    completed = 0
    for task_id, pairs in pairs_by_task.items():
        task = TASKS.get(task_id)
        if task is not None and pairs == task.correct_pairs:
            completed += 1
    return completed


def _terminal_solved(db: Session, user_id: str) -> int:
    logs = db.scalars(
        select(ActionLog).where(
            ActionLog.user_id == user_id,
            ActionLog.action_type == TERMINAL_ACTION_TYPE,
        )
    ).all()
    solved: set[str] = set()
    for log in logs:
        solved.update((log.payload or {}).get("solvedTaskIds") or [])
    return len(solved)


def _quiz_metrics(db: Session, user_id: str) -> tuple[int, int]:
    """返回 (答对的不同题目数, 覆盖的分类数)。"""
    logs = db.scalars(
        select(ActionLog).where(
            ActionLog.user_id == user_id,
            ActionLog.action_type == "QUIZ_ANSWER",
        )
    ).all()
    quiz_ids = {
        (log.payload or {}).get("quizId")
        for log in logs
        if (log.payload or {}).get("correct") is True
    }
    quiz_ids.discard(None)
    if not quiz_ids:
        return 0, 0

    categories = set(
        db.scalars(
            select(KnowledgeNode.category)
            .join(Quiz, Quiz.node_id == KnowledgeNode.id)
            .where(Quiz.id.in_(quiz_ids), KnowledgeNode.status == "PUBLISHED")
        )
    )
    return len(quiz_ids), len(categories)


def collect_metrics(db: Session, user: User) -> dict[str, int]:
    explored = {
        (log.payload or {}).get("nodeId")
        for log in db.scalars(
            select(ActionLog).where(
                ActionLog.user_id == user.id,
                ActionLog.action_type == "PART_DISCOVER",
            )
        ).all()
    }
    quiz_correct, quiz_categories = _quiz_metrics(db, user.id)
    interview_best = db.scalar(
        select(InterviewSession.total_score)
        .where(InterviewSession.user_id == user.id, InterviewSession.status == "FINISHED")
        .order_by(InterviewSession.total_score.desc())
        .limit(1)
    )
    boss_cleared = db.scalar(
        select(ActionLog.id).where(
            ActionLog.user_id == user.id,
            ActionLog.action_type == BOSS_CLEAR_ACTION,
        )
    )

    return {
        "explore": len({item for item in explored if item}),
        "quiz_correct": quiz_correct,
        "quiz_categories": quiz_categories,
        "wiring_completed": _wiring_completed(db, user.id),
        "terminal_completed": _terminal_solved(db, user.id),
        "interview_best": int(interview_best or 0),
        "boss_cleared": 1 if boss_cleared else 0,
        "xp": user.xp,
    }


# 徽章 code -> 指标键；新增徽章时只需在这里挂一个指标
_METRIC_KEYS = {
    "first_light": "explore",
    "quiz_starter": "quiz_correct",
    "wiring_master": "wiring_completed",
    "terminal_operator": "terminal_completed",
    "interview_pass": "interview_best",
    "boss_slayer": "boss_cleared",
    "level_five": "xp",
    "three_lines": "quiz_categories",
}


def build_badges(db: Session, user: User) -> dict:
    metrics = collect_metrics(db, user)
    badges = []
    for badge in BADGES:
        progress = int(metrics.get(_METRIC_KEYS[badge.code], 0))
        badges.append(
            {
                "code": badge.code,
                "name": badge.name,
                "description": badge.description,
                "requirement": badge.requirement,
                "icon": badge.icon,
                "target": badge.target,
                "progress": progress,
                "earned": progress >= badge.target,
            }
        )
    earned_count = sum(1 for badge in badges if badge["earned"])
    return {"badges": badges, "earned_count": earned_count, "total": len(badges)}
