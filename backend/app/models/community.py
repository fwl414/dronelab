from datetime import datetime

from sqlalchemy import (
    JSON,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.knowledge import utcnow
from app.models.user import User


class CommunityEntry(Base):
    """社区题目（UGC）：先审后发，状态机 PENDING → PUBLISHED / REJECTED / REMOVED。"""

    __tablename__ = "community_entries"
    __table_args__ = (Index("ix_community_entries_status_created", "status", "created_at"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    author_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="GENERAL", nullable=False)
    # 关联知识库节点 key，用于作答后回链到对应知识点
    node_key: Mapped[str | None] = mapped_column(String(120), nullable=True)
    difficulty: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    options: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    answer_index: Mapped[int] = mapped_column(Integer, nullable=False)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="PENDING", nullable=False)
    review_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    play_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    like_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    author: Mapped[User] = relationship()


class CommunityAttempt(Base):
    """社区作答记录：首次答对才加 XP，并按用户+题目去重判断。"""

    __tablename__ = "community_attempts"
    __table_args__ = (Index("ix_community_attempts_entry_user", "entry_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    entry_id: Mapped[str] = mapped_column(
        ForeignKey("community_entries.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    selected_index: Mapped[int] = mapped_column(Integer, nullable=False)
    correct: Mapped[bool] = mapped_column(default=False, nullable=False)
    xp_awarded: Mapped[bool] = mapped_column(default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CommunityReport(Base):
    """举报记录：同一用户对同一条目只能举报一次，累计阈值自动下架。"""

    __tablename__ = "community_reports"
    __table_args__ = (
        UniqueConstraint("entry_id", "reporter_id", name="uq_community_reports_entry_reporter"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    entry_id: Mapped[str] = mapped_column(
        ForeignKey("community_entries.id", ondelete="CASCADE"), index=True, nullable=False
    )
    reporter_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    reason: Mapped[str] = mapped_column(String(32), nullable=False)
    detail: Mapped[str | None] = mapped_column(String(200), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="OPEN", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    entry: Mapped[CommunityEntry] = relationship()


class CommunityLike(Base):
    """点赞：复合主键天然去重。"""

    __tablename__ = "community_likes"

    entry_id: Mapped[str] = mapped_column(
        ForeignKey("community_entries.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


__all__ = ["CommunityEntry", "CommunityAttempt", "CommunityReport", "CommunityLike"]
