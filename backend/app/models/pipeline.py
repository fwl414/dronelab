from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class RawPage(Base):
    """抓取快照索引（对应设计文档 2.8 raw_pages）。

    命中同一 URL 时更新索引；content_hash 用于跨 URL 去重。
    """

    __tablename__ = "raw_pages"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    url: Mapped[str] = mapped_column(String(1024), unique=True, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(256), default="", nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    raw_path: Mapped[str] = mapped_column(String(1024), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="FETCHED", nullable=False)
    status_code: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    run_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)


class ReviewTask(Base):
    """审核队列（对应设计文档 2.7 / 2.8 review_tasks）。

    状态机：PENDING → APPROVED → PUBLISHED；PENDING → REJECTED / MERGED。
    warnings 保存自动校验的告警，reason 保存人工驳回原因。
    """

    __tablename__ = "review_tasks"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    node_key: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    node_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(16), default="PENDING", nullable=False, index=True)
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    warnings: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    reviewer: Mapped[str | None] = mapped_column(String(64), nullable=True)
    run_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    source_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "node_key": self.node_key,
            "node_id": self.node_id,
            "status": self.status,
            "reason": self.reason,
            "warnings": self.warnings or [],
            "reviewer": self.reviewer,
        }
