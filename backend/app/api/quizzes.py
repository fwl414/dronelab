from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, KnowledgeNode, Quiz, User
from app.schemas.quiz import QuizAttemptCreate, QuizAttemptOut, QuizOut

router = APIRouter(tags=["quizzes"])

# 随堂练习固定挂在这个逻辑会话下，便于复盘时按会话回放
PRACTICE_SESSION_ID = "practice"
QUIZ_ACTION_TYPE = "QUIZ_ANSWER"
# 首次答对才加分，避免反复刷同一道题
XP_PER_CORRECT_QUIZ = 10


@router.get("/api/knowledge/{node_id}/quizzes", response_model=list[QuizOut])
def list_node_quizzes(node_id: str, db: Session = Depends(get_db)) -> list[Quiz]:
    node = db.get(KnowledgeNode, node_id)
    if node is None or node.status != "PUBLISHED":
        raise HTTPException(status_code=404, detail=f"知识点 {node_id} 不存在或未发布")

    stmt = select(Quiz).where(Quiz.node_id == node_id).order_by(Quiz.id)
    return list(db.scalars(stmt))


@router.post("/api/quizzes/{quiz_id}/attempts", response_model=QuizAttemptOut, status_code=201)
def submit_quiz_attempt(
    quiz_id: str,
    payload: QuizAttemptCreate,
    db: Session = Depends(get_db),
) -> QuizAttemptOut:
    quiz = db.get(Quiz, quiz_id)
    if quiz is None:
        raise HTTPException(status_code=404, detail=f"题目 {quiz_id} 不存在")

    node = db.get(KnowledgeNode, quiz.node_id)
    if node is None or node.status != "PUBLISHED":
        raise HTTPException(status_code=404, detail=f"知识点 {quiz.node_id} 不存在或未发布")

    if payload.selected_index >= len(quiz.options):
        raise HTTPException(
            status_code=422,
            detail=f"selected_index 超出范围，本题共 {len(quiz.options)} 个选项",
        )

    user = db.get(User, payload.user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {payload.user_id} 不存在")

    correct = payload.selected_index == quiz.answer_index
    already_credited = _has_correct_attempt(db, payload.user_id, quiz_id)
    xp_awarded = XP_PER_CORRECT_QUIZ if correct and not already_credited else 0
    if xp_awarded:
        user.xp += xp_awarded

    db.add(
        ActionLog(
            id=f"log_{uuid4().hex[:10]}",
            user_id=payload.user_id,
            session_id=PRACTICE_SESSION_ID,
            action_type=QUIZ_ACTION_TYPE,
            payload={
                "quizId": quiz_id,
                "nodeId": quiz.node_id,
                "selectedIndex": payload.selected_index,
                "correct": correct,
                "xpAwarded": xp_awarded,
            },
        )
    )
    db.commit()

    return QuizAttemptOut(
        quiz_id=quiz.id,
        node_id=quiz.node_id,
        selected_index=payload.selected_index,
        answer_index=quiz.answer_index,
        correct=correct,
        explanation=quiz.explanation,
        xp_awarded=xp_awarded,
        already_credited=already_credited,
    )


def _has_correct_attempt(db: Session, user_id: str, quiz_id: str) -> bool:
    """按用户已有的 QUIZ_ANSWER 记录判断该题是否已加过分。"""
    logs = db.scalars(
        select(ActionLog).where(
            ActionLog.user_id == user_id,
            ActionLog.action_type == QUIZ_ACTION_TYPE,
        )
    ).all()
    return any(
        (log.payload or {}).get("quizId") == quiz_id and (log.payload or {}).get("correct") is True
        for log in logs
    )
