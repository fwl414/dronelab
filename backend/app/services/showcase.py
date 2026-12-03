"""方案广场 / 方案对决 / 事故复盘库的业务逻辑。

内容发布即公开，频控与点赞去重沿用社区模块的做法；对决投票一人一票。
"""

from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.ratelimit import limiter
from app.models import ArenaMatch, ArenaVote, CrashRecord, ShowcaseLike, ShowcasePost, User
from app.schemas.showcase import (
    ArenaOut,
    CrashRecordCreate,
    CrashRecordOut,
    ShowcasePostCreate,
    ShowcasePostOut,
)

# 频控阈值：方案与事故按天限发，投票按分钟限流
POST_DAILY_LIMIT = 5
CRASH_DAILY_LIMIT = 10
VOTE_PER_MINUTE_LIMIT = 60


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid4().hex[:8]}"


def _liked_ids(db: Session, user: User | None, post_ids: list[str]) -> set[str]:
    if user is None or not post_ids:
        return set()
    rows = db.scalars(
        select(ShowcaseLike.post_id).where(
            ShowcaseLike.user_id == user.id,
            ShowcaseLike.post_id.in_(post_ids),
        )
    )
    return set(rows)


def post_out(post: ShowcasePost, liked: bool = False) -> ShowcasePostOut:
    return ShowcasePostOut(
        id=post.id,
        author_id=post.author_id,
        author_name=post.author.username,
        title=post.title,
        summary=post.summary,
        content=post.content,
        category=post.category,
        tags=list(post.tags or []),
        like_count=post.like_count,
        liked=liked,
        created_at=post.created_at,
    )


def list_posts(
    db: Session,
    category: str | None = None,
    tag: str | None = None,
    limit: int = 50,
    offset: int = 0,
    user: User | None = None,
) -> list[ShowcasePostOut]:
    stmt = (
        select(ShowcasePost)
        .options(joinedload(ShowcasePost.author))
        .where(ShowcasePost.status == "PUBLISHED")
        .order_by(ShowcasePost.created_at.desc())
    )
    if category:
        stmt = stmt.where(ShowcasePost.category == category)
    posts = list(db.scalars(stmt))
    # 标签存的是 JSON 数组，SQLite/PG 的包含查询语法不一致，这里统一在 Python 侧过滤
    if tag:
        posts = [post for post in posts if tag in (post.tags or [])]
    posts = posts[offset : offset + limit]
    liked = _liked_ids(db, user, [post.id for post in posts])
    return [post_out(post, post.id in liked) for post in posts]


def get_post(db: Session, post_id: str, user: User | None = None) -> ShowcasePostOut:
    post = db.get(ShowcasePost, post_id)
    if post is None or (post.status != "PUBLISHED" and (user is None or user.id != post.author_id)):
        raise HTTPException(status_code=404, detail=f"方案 {post_id} 不存在")
    liked = _liked_ids(db, user, [post.id])
    return post_out(post, post.id in liked)


def create_post(db: Session, author: User, payload: ShowcasePostCreate) -> ShowcasePostOut:
    limiter.hit("showcase.publish", author.id, limit=POST_DAILY_LIMIT, window_seconds=86400)
    post = ShowcasePost(
        id=_new_id("sp"),
        author_id=author.id,
        status="PUBLISHED",
        **payload.model_dump(),
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    return post_out(post)


def toggle_like(db: Session, post_id: str, user: User) -> tuple[bool, int]:
    post = db.get(ShowcasePost, post_id)
    if post is None or post.status != "PUBLISHED":
        raise HTTPException(status_code=404, detail=f"方案 {post_id} 不存在")

    like = db.get(ShowcaseLike, (post.id, user.id))
    if like is not None:
        db.delete(like)
        post.like_count = max(0, post.like_count - 1)
        liked = False
    else:
        db.add(ShowcaseLike(post_id=post.id, user_id=user.id))
        post.like_count += 1
        liked = True
    db.commit()
    db.refresh(post)
    return liked, post.like_count


def arena_out(match: ArenaMatch, voted_side: str | None = None) -> ArenaOut:
    return ArenaOut(
        id=match.id,
        title=match.title,
        description=match.description,
        category=match.category,
        option_a_title=match.option_a_title,
        option_a_detail=match.option_a_detail,
        option_b_title=match.option_b_title,
        option_b_detail=match.option_b_detail,
        vote_a=match.vote_a,
        vote_b=match.vote_b,
        voted_side=voted_side,
        status=match.status,
        created_at=match.created_at,
    )


def list_arenas(db: Session, user: User | None = None) -> list[ArenaOut]:
    # 进行中的对决排在前面，同状态按发布时间倒序
    matches = list(
        db.scalars(
            select(ArenaMatch).order_by(ArenaMatch.status.desc(), ArenaMatch.created_at.desc())
        )
    )
    votes: dict[str, str] = {}
    if user is not None and matches:
        rows = db.scalars(
            select(ArenaVote).where(
                ArenaVote.user_id == user.id,
                ArenaVote.match_id.in_([match.id for match in matches]),
            )
        )
        votes = {vote.match_id: vote.side for vote in rows}
    return [arena_out(match, votes.get(match.id)) for match in matches]


def vote(db: Session, match_id: str, user: User, side: str) -> ArenaOut:
    limiter.hit("showcase.vote", user.id, limit=VOTE_PER_MINUTE_LIMIT, window_seconds=60)
    match = db.get(ArenaMatch, match_id)
    if match is None:
        raise HTTPException(status_code=404, detail=f"对决 {match_id} 不存在")
    if match.status != "OPEN":
        raise HTTPException(status_code=409, detail="该对决已结束，不能再投票")
    if db.get(ArenaVote, (match.id, user.id)) is not None:
        raise HTTPException(status_code=409, detail="你已经投过票了，同一组对决只能投一次")

    db.add(ArenaVote(match_id=match.id, user_id=user.id, side=side))
    if side == "A":
        match.vote_a += 1
    else:
        match.vote_b += 1
    db.commit()
    db.refresh(match)
    return arena_out(match, side)


def crash_out(record: CrashRecord) -> CrashRecordOut:
    return CrashRecordOut(
        id=record.id,
        author_id=record.author_id,
        author_name=record.author.username,
        title=record.title,
        aircraft=record.aircraft,
        cause_tag=record.cause_tag,
        damage_level=record.damage_level,
        loss_amount=record.loss_amount,
        description=record.description,
        lesson=record.lesson,
        log_name=record.log_name,
        log_ref=record.log_ref,
        created_at=record.created_at,
    )


def list_crashes(
    db: Session,
    cause_tag: str | None = None,
    damage_level: int | None = None,
    limit: int = 50,
) -> list[CrashRecordOut]:
    stmt = (
        select(CrashRecord)
        .options(joinedload(CrashRecord.author))
        .where(CrashRecord.status == "PUBLISHED")
        .order_by(CrashRecord.created_at.desc())
        .limit(limit)
    )
    if cause_tag:
        stmt = stmt.where(CrashRecord.cause_tag == cause_tag)
    if damage_level is not None:
        stmt = stmt.where(CrashRecord.damage_level == damage_level)
    return [crash_out(record) for record in db.scalars(stmt)]


def get_crash(db: Session, crash_id: str) -> CrashRecordOut:
    record = db.get(CrashRecord, crash_id)
    if record is None or record.status != "PUBLISHED":
        raise HTTPException(status_code=404, detail=f"事故记录 {crash_id} 不存在")
    return crash_out(record)


def create_crash(db: Session, author: User, payload: CrashRecordCreate) -> CrashRecordOut:
    limiter.hit("showcase.crash", author.id, limit=CRASH_DAILY_LIMIT, window_seconds=86400)
    record = CrashRecord(
        id=_new_id("crash"),
        author_id=author.id,
        status="PUBLISHED",
        **payload.model_dump(),
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return crash_out(record)
