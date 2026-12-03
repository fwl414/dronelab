"""学习计划进度：按用户保存已勾选的任务 id。

计划内容本身是代码里的静态文案（见 services/study_plan.py），
这里只存进度，避免每次改文案都要迁移数据。
"""

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.knowledge import utcnow


class StudyPlanProgress(Base):
    __tablename__ = "study_plan_progress"

    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    completed: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    # 曾经加过分的任务：取消勾选不清除，避免反复勾选刷 XP
    awarded: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )
