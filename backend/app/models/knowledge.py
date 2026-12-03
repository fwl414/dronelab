from datetime import datetime, timezone
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

# 故障排查关系：现象 → 原因 → 处置，另有 RELATED 用来挂原理知识点。
# 库里只存单向边，查询时按两个方向展开，对使用者表现为双向链接。
LINK_SYMPTOM_CAUSE = "SYMPTOM_CAUSE"
LINK_CAUSE_ACTION = "CAUSE_ACTION"
LINK_RELATED = "RELATED"
LINK_RELATIONS = (LINK_SYMPTOM_CAUSE, LINK_CAUSE_ACTION, LINK_RELATED)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class KnowledgeNode(Base):
    """知识点 / 部件字典（对应设计文档 3.2 KnowledgeNode）。"""

    __tablename__ = "knowledge_nodes"
    __table_args__ = (Index("ix_knowledge_nodes_category_difficulty", "category", "difficulty"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    node_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    difficulty: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    model_anchor: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    content_markdown: Mapped[str] = mapped_column(Text, default="", nullable=False)
    video_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    source_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    content_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="PENDING", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    quizzes: Mapped[list["Quiz"]] = relationship(back_populates="node", cascade="all, delete-orphan")
    interview_questions: Mapped[list["InterviewQuestion"]] = relationship(
        back_populates="node", cascade="all, delete-orphan"
    )


class Quiz(Base):
    """知识点下的选择题。"""

    __tablename__ = "quizzes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    node_id: Mapped[str] = mapped_column(
        ForeignKey("knowledge_nodes.id", ondelete="CASCADE"), index=True, nullable=False
    )
    question: Mapped[str] = mapped_column(Text, nullable=False)
    options: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    answer_index: Mapped[int] = mapped_column(Integer, nullable=False)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)

    node: Mapped[KnowledgeNode] = relationship(back_populates="quizzes")


class InterviewQuestion(Base):
    """面试题，供 AI 模拟面试引擎抽题。"""

    __tablename__ = "interview_questions"
    __table_args__ = (Index("ix_interview_questions_job_role_difficulty", "job_role", "difficulty"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    node_id: Mapped[str] = mapped_column(
        ForeignKey("knowledge_nodes.id", ondelete="CASCADE"), index=True, nullable=False
    )
    job_role: Mapped[str] = mapped_column(String(64), nullable=False)
    dimension: Mapped[str] = mapped_column(String(32), default="KNOWLEDGE", nullable=False)
    difficulty: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    reference_answer: Mapped[str | None] = mapped_column(Text, nullable=True)
    # 评分关键词与预置追问：规则评分与追问都以此为依据
    rubric_keywords: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    follow_up_seeds: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    source_url: Mapped[str | None] = mapped_column(String(512), nullable=True)

    node: Mapped[KnowledgeNode] = relationship(back_populates="interview_questions")


class KnowledgeLink(Base):
    """故障排查链：现象 → 原因 → 处置 的有向边。

    只存有向边（SYMPTOM_CAUSE / CAUSE_ACTION），双向性由查询层展开：
    现象页能看到原因与处置，处置页也能反查原因与现象。
    """

    __tablename__ = "knowledge_links"
    __table_args__ = (
        UniqueConstraint("from_id", "to_id", "relation", name="uq_knowledge_links_edge"),
        Index("ix_knowledge_links_from", "from_id"),
        Index("ix_knowledge_links_to", "to_id"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    from_id: Mapped[str] = mapped_column(
        ForeignKey("knowledge_nodes.id", ondelete="CASCADE"), nullable=False
    )
    to_id: Mapped[str] = mapped_column(
        ForeignKey("knowledge_nodes.id", ondelete="CASCADE"), nullable=False
    )
    # SYMPTOM_CAUSE：from 是现象、to 是原因；CAUSE_ACTION：from 是原因、to 是处置
    relation: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
