from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.knowledge import utcnow
from app.models.user import User


class ShowcasePost(Base):
    """方案广场：公开分享的整机配置 / 调参 / 任务方案，发布即公开。"""

    __tablename__ = "showcase_posts"
    __table_args__ = (Index("ix_showcase_posts_category_created", "category", "created_at"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    author_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    summary: Mapped[str] = mapped_column(String(300), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="GENERAL", nullable=False)
    # 标签做展示型筛选，最多 5 个，服务端负责去重与长度校验
    tags: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    like_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="PUBLISHED", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    author: Mapped[User] = relationship()


class ShowcaseLike(Base):
    """方案点赞：复合主键天然去重。"""

    __tablename__ = "showcase_likes"

    post_id: Mapped[str] = mapped_column(
        ForeignKey("showcase_posts.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ArenaMatch(Base):
    """方案对决：A/B 两个方案比支持率，一人一票、不可改票。"""

    __tablename__ = "showcase_arena_matches"
    __table_args__ = (Index("ix_showcase_arena_status_created", "status", "created_at"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="GENERAL", nullable=False)
    option_a_title: Mapped[str] = mapped_column(String(80), nullable=False)
    option_a_detail: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    option_b_title: Mapped[str] = mapped_column(String(80), nullable=False)
    option_b_detail: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    vote_a: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    vote_b: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="OPEN", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ArenaVote(Base):
    """对决投票：复合主键保证同一用户对同一组对决只能投一次。"""

    __tablename__ = "showcase_arena_votes"

    match_id: Mapped[str] = mapped_column(
        ForeignKey("showcase_arena_matches.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    side: Mapped[str] = mapped_column(String(1), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CrashRecord(Base):
    """事故复盘库：记录经过、原因标签、损失与教训，并回链到飞行复盘 / 学习成果。"""

    __tablename__ = "crash_records"
    __table_args__ = (Index("ix_crash_records_cause_created", "cause_tag", "created_at"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    author_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    aircraft: Mapped[str] = mapped_column(String(64), nullable=False)
    cause_tag: Mapped[str] = mapped_column(String(32), nullable=False)
    # 1 轻微 / 2 中度 / 3 严重 / 4 报废
    damage_level: Mapped[int] = mapped_column(Integer, nullable=False)
    loss_amount: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    lesson: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # 只记录日志文件名与引用标识，不上传原始日志，避免大文件与隐私问题
    log_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    log_ref: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="PUBLISHED", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    author: Mapped[User] = relationship()


__all__ = [
    "ShowcasePost",
    "ShowcaseLike",
    "ArenaMatch",
    "ArenaVote",
    "CrashRecord",
]
