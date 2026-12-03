from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.ratelimit import limiter
from app.models import (
    ActionLog,
    CommunityAttempt,
    CommunityEntry,
    CommunityLike,
    CommunityReport,
    User,
)
from app.models.knowledge import utcnow
from app.schemas.community import (
    EntryAdminOut,
    EntryCreate,
    EntryOut,
    LeaderboardRow,
    PlayResult,
    ReportOut,
)

# 社区作答统一挂在这个逻辑会话下，便于黑匣子复盘
COMMUNITY_SESSION_ID = "community"
COMMUNITY_ACTION_TYPE = "COMMUNITY_ANSWER"
XP_PER_CORRECT_COMMUNITY = 10
AUTO_REMOVE_REPORT_THRESHOLD = 3

# 频控阈值：按用户维度、固定窗口，超限返回 429
PUBLISH_DAILY_LIMIT = 5
PLAY_PER_MINUTE_LIMIT = 60
REPORT_DAILY_LIMIT = 10


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid4().hex[:8]}"


def entry_out(entry: CommunityEntry) -> EntryOut:
    return EntryOut(
        id=entry.id,
        author_id=entry.author_id,
        author_name=entry.author.username,
        title=entry.title,
        category=entry.category,
        node_key=entry.node_key,
        difficulty=entry.difficulty,
        question=entry.question,
        options=list(entry.options),
        status=entry.status,
        review_note=entry.review_note,
        play_count=entry.play_count,
        correct_count=entry.correct_count,
        like_count=entry.like_count,
        created_at=entry.created_at,
        published_at=entry.published_at,
    )


def entry_admin_out(entry: CommunityEntry) -> EntryAdminOut:
    return EntryAdminOut(
        **entry_out(entry).model_dump(),
        answer_index=entry.answer_index,
        explanation=entry.explanation,
    )


def report_out(report: CommunityReport, entry_title: str) -> ReportOut:
    return ReportOut(
        id=report.id,
        entry_id=report.entry_id,
        entry_title=entry_title,
        reporter_id=report.reporter_id,
        reason=report.reason,
        detail=report.detail,
        status=report.status,
        created_at=report.created_at,
    )


def get_entry(db: Session, entry_id: str) -> CommunityEntry:
    entry = db.get(CommunityEntry, entry_id)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"社区题目 {entry_id} 不存在")
    return entry


def ensure_visible(entry: CommunityEntry, user: User | None) -> None:
    """未发布条目只对作者与管理员可见，其余一律按不存在处理。"""
    if entry.status == "PUBLISHED":
        return
    if user is not None and (user.id == entry.author_id or user.role == "ADMIN"):
        return
    raise HTTPException(status_code=404, detail=f"社区题目 {entry.id} 不存在")


def ensure_can_edit(entry: CommunityEntry, user: User) -> None:
    if user.id != entry.author_id and user.role != "ADMIN":
        raise HTTPException(status_code=403, detail="只能编辑自己发布的题目")
    if entry.status == "REMOVED":
        raise HTTPException(status_code=409, detail="已下架的题目不能再编辑")


def list_entries(
    db: Session,
    category: str | None = None,
    difficulty: int | None = None,
    limit: int = 20,
    offset: int = 0,
) -> list[EntryOut]:
    stmt = (
        select(CommunityEntry)
        .options(joinedload(CommunityEntry.author))
        .where(CommunityEntry.status == "PUBLISHED")
        .order_by(CommunityEntry.published_at.desc(), CommunityEntry.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    if category:
        stmt = stmt.where(CommunityEntry.category == category)
    if difficulty is not None:
        stmt = stmt.where(CommunityEntry.difficulty == difficulty)
    return [entry_out(entry) for entry in db.scalars(stmt)]


def list_own_entries(db: Session, user: User, status: str | None = None) -> list[EntryOut]:
    stmt = (
        select(CommunityEntry)
        .options(joinedload(CommunityEntry.author))
        .where(CommunityEntry.author_id == user.id)
        .order_by(CommunityEntry.created_at.desc())
    )
    if status:
        stmt = stmt.where(CommunityEntry.status == status)
    return [entry_out(entry) for entry in db.scalars(stmt)]


def create_entry(db: Session, author: User, payload: EntryCreate) -> CommunityEntry:
    limiter.hit(
        "community.publish",
        author.id,
        limit=PUBLISH_DAILY_LIMIT,
        window_seconds=86400,
    )
    entry = CommunityEntry(
        id=_new_id("ce"),
        author_id=author.id,
        status="PENDING",
        **payload.model_dump(),
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry


def update_entry(db: Session, entry: CommunityEntry, payload: EntryCreate) -> CommunityEntry:
    for field, value in payload.model_dump().items():
        setattr(entry, field, value)
    # 已发布内容改动必须重新审核
    entry.status = "PENDING"
    entry.review_note = None
    entry.published_at = None
    db.commit()
    db.refresh(entry)
    return entry


def withdraw_entry(db: Session, entry: CommunityEntry) -> CommunityEntry:
    if entry.status != "REMOVED":
        entry.status = "REMOVED"
        entry.review_note = "作者主动下架"
        db.commit()
        db.refresh(entry)
    return entry


def play_entry(db: Session, entry: CommunityEntry, user: User, selected_index: int) -> PlayResult:
    limiter.hit(
        "community.play",
        user.id,
        limit=PLAY_PER_MINUTE_LIMIT,
        window_seconds=60,
    )
    if entry.status != "PUBLISHED":
        raise HTTPException(status_code=409, detail="该条目未发布，暂不可作答")
    if selected_index >= len(entry.options):
        raise HTTPException(
            status_code=422,
            detail=f"selected_index 超出范围，本题共 {len(entry.options)} 个选项",
        )

    correct = selected_index == entry.answer_index
    already_credited = _has_correct_attempt(db, entry.id, user.id)
    # 作者自己答自己的题不加 XP，防止刷分
    xp_awarded = 0
    if correct and not already_credited and entry.author_id != user.id:
        xp_awarded = XP_PER_CORRECT_COMMUNITY
        user.xp += xp_awarded

    entry.play_count += 1
    if correct:
        entry.correct_count += 1

    db.add(
        CommunityAttempt(
            id=_new_id("ca"),
            entry_id=entry.id,
            user_id=user.id,
            selected_index=selected_index,
            correct=correct,
            xp_awarded=xp_awarded > 0,
        )
    )
    db.add(
        ActionLog(
            id=_new_id("log"),
            user_id=user.id,
            session_id=COMMUNITY_SESSION_ID,
            action_type=COMMUNITY_ACTION_TYPE,
            payload={
                "entryId": entry.id,
                "selectedIndex": selected_index,
                "correct": correct,
                "xpAwarded": xp_awarded,
            },
        )
    )
    db.commit()
    db.refresh(entry)

    return PlayResult(
        entry_id=entry.id,
        selected_index=selected_index,
        answer_index=entry.answer_index,
        correct=correct,
        explanation=entry.explanation,
        xp_awarded=xp_awarded,
        already_credited=already_credited,
        play_count=entry.play_count,
    )


def toggle_like(db: Session, entry: CommunityEntry, user: User) -> tuple[bool, int]:
    if entry.status != "PUBLISHED":
        raise HTTPException(status_code=409, detail="该条目未发布，暂不可点赞")

    like = db.get(CommunityLike, (entry.id, user.id))
    if like is not None:
        db.delete(like)
        entry.like_count = max(0, entry.like_count - 1)
        liked = False
    else:
        db.add(CommunityLike(entry_id=entry.id, user_id=user.id))
        entry.like_count += 1
        liked = True
    db.commit()
    db.refresh(entry)
    return liked, entry.like_count


def create_report(
    db: Session, entry: CommunityEntry, reporter: User, reason: str, detail: str | None
) -> CommunityReport:
    limiter.hit(
        "community.report",
        reporter.id,
        limit=REPORT_DAILY_LIMIT,
        window_seconds=86400,
    )
    if entry.status != "PUBLISHED":
        raise HTTPException(status_code=409, detail="仅已发布条目可以举报")
    if entry.author_id == reporter.id:
        raise HTTPException(status_code=422, detail="不能举报自己发布的条目")

    duplicate = db.scalar(
        select(CommunityReport.id).where(
            CommunityReport.entry_id == entry.id,
            CommunityReport.reporter_id == reporter.id,
        )
    )
    if duplicate:
        raise HTTPException(status_code=409, detail="你已举报过该条目")

    report = CommunityReport(
        id=_new_id("cr"),
        entry_id=entry.id,
        reporter_id=reporter.id,
        reason=reason,
        detail=detail,
        status="OPEN",
    )
    db.add(report)
    db.flush()

    open_reports = db.scalar(
        select(func.count())
        .select_from(CommunityReport)
        .where(CommunityReport.entry_id == entry.id, CommunityReport.status == "OPEN")
    )
    if open_reports >= AUTO_REMOVE_REPORT_THRESHOLD:
        entry.status = "REMOVED"
        entry.review_note = f"举报达到 {AUTO_REMOVE_REPORT_THRESHOLD} 条，自动下架待复核"

    db.commit()
    db.refresh(report)
    db.refresh(entry)
    return report


def review_entry(
    db: Session, entry: CommunityEntry, action: str, note: str | None
) -> CommunityEntry:
    if entry.status == "REMOVED":
        raise HTTPException(status_code=409, detail="已下架条目不能再审核")
    if action == "approve":
        if entry.status == "PUBLISHED":
            raise HTTPException(status_code=409, detail="该条目已发布")
        entry.status = "PUBLISHED"
        entry.published_at = utcnow()
        entry.review_note = None
    else:
        if entry.status == "REJECTED":
            raise HTTPException(status_code=409, detail="该条目已被驳回")
        entry.status = "REJECTED"
        entry.review_note = note or "内容不符合社区规范"
    db.commit()
    db.refresh(entry)
    return entry


def get_report(db: Session, report_id: str) -> CommunityReport:
    report = db.get(CommunityReport, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail=f"举报记录 {report_id} 不存在")
    return report


def list_review_queue(db: Session) -> list[EntryAdminOut]:
    stmt = (
        select(CommunityEntry)
        .options(joinedload(CommunityEntry.author))
        .where(CommunityEntry.status == "PENDING")
        .order_by(CommunityEntry.created_at.asc())
    )
    return [entry_admin_out(entry) for entry in db.scalars(stmt)]


def list_open_reports(db: Session, limit: int = 50) -> list[ReportOut]:
    stmt = (
        select(CommunityReport)
        .options(joinedload(CommunityReport.entry))
        .where(CommunityReport.status == "OPEN")
        .order_by(CommunityReport.created_at.asc())
        .limit(limit)
    )
    return [report_out(report, report.entry.title) for report in db.scalars(stmt)]


def resolve_report(db: Session, report: CommunityReport, action: str) -> CommunityReport:
    if report.status != "OPEN":
        raise HTTPException(status_code=409, detail="该举报已处理")
    if action == "dismiss":
        report.status = "DISMISSED"
    else:
        report.status = "RESOLVED"
        report.entry.status = "REMOVED"
        report.entry.review_note = "管理员核实后下架"
    db.commit()
    db.refresh(report)
    return report


def leaderboard(db: Session, limit: int = 10) -> list[LeaderboardRow]:
    correct_count = func.count(CommunityAttempt.id).label("correct_count")
    stmt = (
        select(CommunityAttempt.user_id, User.username, User.xp, correct_count)
        .join(User, User.id == CommunityAttempt.user_id)
        .join(CommunityEntry, CommunityEntry.id == CommunityAttempt.entry_id)
        .where(
            CommunityAttempt.correct.is_(True),
            # 作者自答不计入排行
            CommunityEntry.author_id != CommunityAttempt.user_id,
        )
        .group_by(CommunityAttempt.user_id, User.username, User.xp)
        .order_by(correct_count.desc(), User.username.asc())
        .limit(limit)
    )
    return [
        LeaderboardRow(user_id=row.user_id, username=row.username, correct_count=row.correct_count, xp=row.xp)
        for row in db.execute(stmt)
    ]


def _has_correct_attempt(db: Session, entry_id: str, user_id: str) -> bool:
    return (
        db.scalar(
            select(CommunityAttempt.id).where(
                CommunityAttempt.entry_id == entry_id,
                CommunityAttempt.user_id == user_id,
                CommunityAttempt.correct.is_(True),
            )
        )
        is not None
    )
