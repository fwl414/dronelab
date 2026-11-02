"""面试历史与统计接口（与 /api/interview/sessions 分开，避免被 {session_id} 路由吞掉）。"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import User
from app.schemas.interview_stats import (
    InterviewHistoryItemOut,
    InterviewStatsOut,
    InterviewTrendPointOut,
    InterviewWeakAggregateOut,
)
from app.services.interview_stats import build_stats, history_items

router = APIRouter(prefix="/api/interview", tags=["interview-stats"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


@router.get("/history", response_model=list[InterviewHistoryItemOut])
def list_history(
    user_id: str = Query(description="学习者用户 ID"),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[InterviewHistoryItemOut]:
    _require_user(db, user_id)
    return [
        InterviewHistoryItemOut(**item) for item in history_items(db, user_id, limit=limit)
    ]


@router.get("/stats", response_model=InterviewStatsOut)
def get_stats(
    user_id: str = Query(description="学习者用户 ID"),
    db: Session = Depends(get_db),
) -> InterviewStatsOut:
    _require_user(db, user_id)
    stats = build_stats(db, user_id)
    return InterviewStatsOut(
        **{
            **stats,
            "latest": InterviewTrendPointOut(**stats["latest"]) if stats["latest"] else None,
            "trend": [InterviewTrendPointOut(**point) for point in stats["trend"]],
            "weak_nodes": [
                InterviewWeakAggregateOut(**node) for node in stats["weak_nodes"]
            ],
        }
    )
