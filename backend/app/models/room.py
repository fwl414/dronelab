from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.knowledge import utcnow
from app.models.user import User


class RoomMatch(Base):
    """房间对局快照：题目与答案在建房时固化，避免题库后续改动影响进行中的对局。"""

    __tablename__ = "room_matches"
    __table_args__ = (Index("ix_room_matches_status_created", "status", "created_at"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    host_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    status: Mapped[str] = mapped_column(String(16), default="WAITING", nullable=False)
    # COMMUNITY 仅社区题；MIXED 表示混入了内置题库
    question_source: Mapped[str] = mapped_column(String(16), default="COMMUNITY", nullable=False)
    questions: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    answers: Mapped[list[int]] = mapped_column(JSON, default=list, nullable=False)
    seconds_per_question: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    current_index: Mapped[int] = mapped_column(Integer, default=-1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    participants: Mapped[list["RoomParticipant"]] = relationship(
        back_populates="match", cascade="all, delete-orphan"
    )


class RoomParticipant(Base):
    """房间成员与结算结果；进行中的实时分数以内存为准，结算时一次性落库。"""

    __tablename__ = "room_participants"
    __table_args__ = (Index("ix_room_participants_match_joined", "match_id", "joined_at"),)

    match_id: Mapped[str] = mapped_column(
        ForeignKey("room_matches.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    username: Mapped[str] = mapped_column(String(64), nullable=False)
    score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    match: Mapped[RoomMatch] = relationship(back_populates="participants")


__all__ = ["RoomMatch", "RoomParticipant", "User"]
