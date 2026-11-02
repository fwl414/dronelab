"""徽章接口：返回全部徽章与当前进度。"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import User
from app.schemas.badges import BadgeListOut
from app.services.badges import build_badges

router = APIRouter(prefix="/api/game/badges", tags=["badges"])


@router.get("", response_model=BadgeListOut)
def list_badges(
    user_id: str = Query(description="学习者用户 ID"),
    db: Session = Depends(get_db),
) -> BadgeListOut:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return BadgeListOut(**build_badges(db, user))
