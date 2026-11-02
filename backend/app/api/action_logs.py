from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, User
from app.models.knowledge import utcnow
from app.schemas.action_log import ActionLogCreate, ActionLogOut

router = APIRouter(prefix="/api/action-logs", tags=["action-logs"])


@router.post("", response_model=ActionLogOut, status_code=201)
def create_action_log(payload: ActionLogCreate, db: Session = Depends(get_db)) -> ActionLog:
    if db.get(User, payload.user_id) is None:
        raise HTTPException(status_code=404, detail=f"用户 {payload.user_id} 不存在")

    log = ActionLog(
        id=f"log_{uuid4().hex[:10]}",
        user_id=payload.user_id,
        session_id=payload.session_id,
        action_type=payload.action_type,
        payload=payload.payload,
        timestamp=payload.timestamp or utcnow(),
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


@router.get("", response_model=list[ActionLogOut])
def list_action_logs(
    session_id: str | None = Query(default=None, description="按会话取整条黑匣子记录，用于时间轴回放"),
    user_id: str | None = Query(default=None, description="按用户取记录，如已发现部件"),
    action_type: str | None = Query(default=None, description="按动作类型过滤，如 PART_DISCOVER"),
    limit: int = Query(default=500, ge=1, le=2000),
    db: Session = Depends(get_db),
) -> list[ActionLog]:
    if not session_id and not user_id:
        raise HTTPException(status_code=422, detail="session_id 与 user_id 至少提供一个")

    stmt = select(ActionLog)
    if session_id:
        stmt = stmt.where(ActionLog.session_id == session_id)
    if user_id:
        stmt = stmt.where(ActionLog.user_id == user_id)
    if action_type:
        stmt = stmt.where(ActionLog.action_type == action_type)

    stmt = stmt.order_by(ActionLog.timestamp, ActionLog.id).limit(limit)
    return list(db.scalars(stmt))
