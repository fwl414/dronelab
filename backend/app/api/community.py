from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user, get_optional_user, require_admin
from app.models import User
from app.schemas.community import (
    EntryAdminOut,
    EntryCreate,
    EntryOut,
    LeaderboardRow,
    LikeResult,
    PlayRequest,
    PlayResult,
    ReportAction,
    ReportCreate,
    ReportOut,
    ReviewAction,
)
from app.services import community

router = APIRouter(tags=["community"])


@router.post("/api/community/entries", response_model=EntryOut, status_code=201)
def create_community_entry(
    payload: EntryCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> EntryOut:
    return community.entry_out(community.create_entry(db, user, payload))


@router.get("/api/community/entries", response_model=list[EntryOut])
def list_community_entries(
    category: str | None = None,
    difficulty: int | None = Query(default=None, ge=1, le=5),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> list[EntryOut]:
    return community.list_entries(db, category=category, difficulty=difficulty, limit=limit, offset=offset)


@router.get("/api/community/entries/mine", response_model=list[EntryOut])
def list_my_community_entries(
    status: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[EntryOut]:
    return community.list_own_entries(db, user, status=status)


@router.get("/api/community/entries/{entry_id}", response_model=EntryOut)
def get_community_entry(
    entry_id: str,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_user),
) -> EntryOut:
    entry = community.get_entry(db, entry_id)
    community.ensure_visible(entry, user)
    return community.entry_out(entry)


@router.put("/api/community/entries/{entry_id}", response_model=EntryOut)
def update_community_entry(
    entry_id: str,
    payload: EntryCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> EntryOut:
    entry = community.get_entry(db, entry_id)
    community.ensure_can_edit(entry, user)
    return community.entry_out(community.update_entry(db, entry, payload))


@router.delete("/api/community/entries/{entry_id}", response_model=EntryOut)
def withdraw_community_entry(
    entry_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> EntryOut:
    entry = community.get_entry(db, entry_id)
    community.ensure_can_edit(entry, user)
    return community.entry_out(community.withdraw_entry(db, entry))


@router.post("/api/community/entries/{entry_id}/play", response_model=PlayResult)
def play_community_entry(
    entry_id: str,
    payload: PlayRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> PlayResult:
    entry = community.get_entry(db, entry_id)
    community.ensure_visible(entry, user)
    return community.play_entry(db, entry, user, payload.selected_index)


@router.post("/api/community/entries/{entry_id}/like", response_model=LikeResult)
def like_community_entry(
    entry_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> LikeResult:
    entry = community.get_entry(db, entry_id)
    community.ensure_visible(entry, user)
    liked, like_count = community.toggle_like(db, entry, user)
    return LikeResult(entry_id=entry.id, liked=liked, like_count=like_count)


@router.post("/api/community/entries/{entry_id}/reports", response_model=ReportOut, status_code=201)
def report_community_entry(
    entry_id: str,
    payload: ReportCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ReportOut:
    entry = community.get_entry(db, entry_id)
    report = community.create_report(db, entry, user, payload.reason, payload.detail)
    return community.report_out(report, entry.title)


@router.get("/api/community/review/queue", response_model=list[EntryAdminOut])
def list_review_queue(
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> list[EntryAdminOut]:
    return community.list_review_queue(db)


@router.post("/api/community/review/{entry_id}", response_model=EntryAdminOut)
def review_community_entry(
    entry_id: str,
    payload: ReviewAction,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> EntryAdminOut:
    entry = community.get_entry(db, entry_id)
    return community.entry_admin_out(community.review_entry(db, entry, payload.action, payload.note))


@router.get("/api/community/reports", response_model=list[ReportOut])
def list_community_reports(
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> list[ReportOut]:
    return community.list_open_reports(db, limit=limit)


@router.post("/api/community/reports/{report_id}/action", response_model=ReportOut)
def resolve_community_report(
    report_id: str,
    payload: ReportAction,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> ReportOut:
    report = community.get_report(db, report_id)
    resolved = community.resolve_report(db, report, payload.action)
    return community.report_out(resolved, resolved.entry.title)


@router.get("/api/community/leaderboard", response_model=list[LeaderboardRow])
def community_leaderboard(
    limit: int = Query(default=10, ge=1, le=50),
    db: Session = Depends(get_db),
) -> list[LeaderboardRow]:
    return community.leaderboard(db, limit=limit)
