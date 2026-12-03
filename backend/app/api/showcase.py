"""方案广场 / 方案对决 / 事故复盘库接口。

列表公开可读，带令牌时额外返回当前用户的点赞与投票状态；写操作一律要求登录。
"""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, get_optional_user
from app.models import User
from app.schemas.showcase import (
    ArenaOut,
    ArenaVoteIn,
    ArenaVoteOut,
    CrashRecordCreate,
    CrashRecordOut,
    ShowcaseLikeOut,
    ShowcasePostCreate,
    ShowcasePostOut,
)
from app.services import showcase

router = APIRouter(prefix="/api/showcase", tags=["showcase"])


@router.get("/posts", response_model=list[ShowcasePostOut])
def list_showcase_posts(
    category: str | None = None,
    tag: str | None = Query(default=None, max_length=16),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_user),
) -> list[ShowcasePostOut]:
    return showcase.list_posts(
        db, category=category, tag=tag, limit=limit, offset=offset, user=user
    )


@router.post("/posts", response_model=ShowcasePostOut, status_code=201)
def create_showcase_post(
    payload: ShowcasePostCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ShowcasePostOut:
    return showcase.create_post(db, user, payload)


@router.get("/posts/{post_id}", response_model=ShowcasePostOut)
def get_showcase_post(
    post_id: str,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_user),
) -> ShowcasePostOut:
    return showcase.get_post(db, post_id, user)


@router.post("/posts/{post_id}/like", response_model=ShowcaseLikeOut)
def like_showcase_post(
    post_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ShowcaseLikeOut:
    liked, like_count = showcase.toggle_like(db, post_id, user)
    return ShowcaseLikeOut(post_id=post_id, liked=liked, like_count=like_count)


@router.get("/arenas", response_model=list[ArenaOut])
def list_arena_matches(
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_user),
) -> list[ArenaOut]:
    return showcase.list_arenas(db, user)


@router.post("/arenas/{match_id}/vote", response_model=ArenaVoteOut)
def vote_arena_match(
    match_id: str,
    payload: ArenaVoteIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ArenaVoteOut:
    result = showcase.vote(db, match_id, user, payload.side)
    return ArenaVoteOut(
        match_id=result.id,
        side=result.voted_side or payload.side,
        vote_a=result.vote_a,
        vote_b=result.vote_b,
    )


@router.get("/crashes", response_model=list[CrashRecordOut])
def list_crash_records(
    cause_tag: str | None = None,
    damage_level: int | None = Query(default=None, ge=1, le=4),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[CrashRecordOut]:
    return showcase.list_crashes(
        db, cause_tag=cause_tag, damage_level=damage_level, limit=limit
    )


@router.post("/crashes", response_model=CrashRecordOut, status_code=201)
def create_crash_record(
    payload: CrashRecordCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CrashRecordOut:
    return showcase.create_crash(db, user, payload)


@router.get("/crashes/{crash_id}", response_model=CrashRecordOut)
def get_crash_record(crash_id: str, db: Session = Depends(get_db)) -> CrashRecordOut:
    return showcase.get_crash(db, crash_id)
