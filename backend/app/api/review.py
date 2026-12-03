from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.models import ActionLog, KnowledgeNode, Quiz, User
from app.schemas.review import MistakeOut, ProgressNodeOut

router = APIRouter(tags=["review"])

QUIZ_ACTION_TYPE = "QUIZ_ANSWER"


def _published_nodes(db: Session) -> list[KnowledgeNode]:
    """与 GET /api/knowledge 使用同一排序，保证前端关卡顺序一致。"""
    return list(
        db.scalars(
            select(KnowledgeNode)
            .where(KnowledgeNode.status == "PUBLISHED")
            .options(selectinload(KnowledgeNode.quizzes))
            .order_by(KnowledgeNode.difficulty, KnowledgeNode.id)
        )
    )


def _quiz_attempts(db: Session, user_id: str) -> list[ActionLog]:
    return list(
        db.scalars(
            select(ActionLog)
            .where(
                ActionLog.user_id == user_id,
                ActionLog.action_type == QUIZ_ACTION_TYPE,
            )
            .order_by(ActionLog.timestamp, ActionLog.id)
        )
    )


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


@router.get("/api/progress", response_model=list[ProgressNodeOut])
def get_progress(
    user_id: str = Query(description="学习者用户 ID"),
    db: Session = Depends(get_db),
) -> list[ProgressNodeOut]:
    """
    关卡进度完全从黑匣子推导，不额外落库：
    - 通关：该知识点的随堂练习全部答对；
    - 解锁：每个分类的第一关默认解锁，其余关卡需上一关通关；
    - 阅读节点：没有随堂练习的知识点不作为解锁门槛，避免把后续关卡永久锁死。
    """
    _require_user(db, user_id)

    correct_quiz_ids: set[str] = set()
    wrong_quiz_ids: set[str] = set()
    for log in _quiz_attempts(db, user_id):
        payload = log.payload or {}
        quiz_id = payload.get("quizId")
        if not quiz_id:
            continue
        if payload.get("correct") is True:
            correct_quiz_ids.add(quiz_id)
        else:
            wrong_quiz_ids.add(quiz_id)

    result: list[ProgressNodeOut] = []
    # 分类 -> 上一关是否通关；None 表示该分类还没有出现过关卡
    previous_completed: dict[str, bool] = {}
    for node in _published_nodes(db):
        quiz_ids = {quiz.id for quiz in node.quizzes}
        quiz_total = len(quiz_ids)
        quiz_correct = len(quiz_ids & correct_quiz_ids)

        # 无题节点是纯阅读内容，不计通关，但必须放行到下一关
        completed = quiz_total > 0 and quiz_correct == quiz_total
        prior = previous_completed.get(node.category)
        unlocked = prior is None or prior
        # 只要还有答错后没订正的题，这个知识点就标为待巩固
        weak = bool(quiz_ids & (wrong_quiz_ids - correct_quiz_ids))

        result.append(
            ProgressNodeOut(
                node_id=node.id,
                title=node.title,
                category=node.category,
                difficulty=node.difficulty,
                unlocked=unlocked,
                completed=completed,
                quiz_total=quiz_total,
                quiz_correct=quiz_correct,
                weak=weak,
            )
        )
        # 只有带随堂练习的节点才参与解锁链
        previous_completed[node.category] = completed if quiz_total > 0 else True

    return result


@router.get("/api/review/mistakes", response_model=list[MistakeOut])
def list_mistakes(
    user_id: str = Query(description="学习者用户 ID"),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[MistakeOut]:
    """错题本：把答错过的题目按最近一次作答倒序返回，并标记是否已订正。"""
    _require_user(db, user_id)

    wrong_count: dict[str, int] = {}
    last_wrong_at: dict[str, datetime] = {}
    mastered_ids: set[str] = set()
    for log in _quiz_attempts(db, user_id):
        payload = log.payload or {}
        quiz_id = payload.get("quizId")
        if not quiz_id:
            continue
        if payload.get("correct") is True:
            mastered_ids.add(quiz_id)
            continue
        wrong_count[quiz_id] = wrong_count.get(quiz_id, 0) + 1
        last_wrong_at[quiz_id] = log.timestamp

    if not wrong_count:
        return []

    quizzes = list(
        db.scalars(
            select(Quiz)
            .where(Quiz.id.in_(wrong_count))
            .options(selectinload(Quiz.node))
        )
    )
    mistakes = [
        MistakeOut(
            quiz_id=quiz.id,
            node_id=quiz.node_id,
            node_title=quiz.node.title,
            question=quiz.question,
            options=quiz.options,
            answer_index=quiz.answer_index,
            explanation=quiz.explanation,
            wrong_count=wrong_count[quiz.id],
            mastered=quiz.id in mastered_ids,
            last_wrong_at=last_wrong_at[quiz.id],
        )
        for quiz in quizzes
        # 未发布知识点的题目不再暴露给前端
        if quiz.node is not None and quiz.node.status == "PUBLISHED"
    ]
    mistakes.sort(key=lambda item: item.last_wrong_at, reverse=True)
    return mistakes[:limit]
