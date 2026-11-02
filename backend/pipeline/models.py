"""管道阶段产物模型。字段命名与设计文档 2.6 的 JSON Schema 对齐（camelCase 别名）。"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class RawPageRecord(BaseModel):
    url: str
    source: str
    title: str = ""
    fetched_at: str
    content_hash: str
    raw_path: str = ""
    status_code: int = 200
    from_cache: bool = False
    status: Literal["FETCHED", "CACHED", "FAILED", "DUPLICATE"] = "FETCHED"
    error: str | None = None


class ParsedDoc(BaseModel):
    url: str
    source: str
    title: str
    updated_at: str | None = None
    markdown: str
    content_hash: str
    fetched_at: str
    raw_path: str


class Chunk(BaseModel):
    id: str
    doc_url: str
    source: str
    doc_title: str
    section_title: str
    anchor: str
    markdown: str
    token_estimate: int
    content_hash: str
    order: int


class StructuredQuiz(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    stem: str
    options: list[str]
    answer_index: int = Field(alias="answerIndex")
    explanation: str | None = None


class StructuredInterview(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    question: str
    rubric_keywords: list[str] = Field(alias="rubricKeywords", default_factory=list)
    reference_answer: str | None = Field(default=None, alias="referenceAnswer")
    follow_up_seeds: list[str] = Field(default_factory=list)


class StructuredNode(BaseModel):
    """2.6 严格约束的输出 Schema。"""

    model_config = ConfigDict(populate_by_name=True)

    title: str
    category: Literal["HARDWARE", "PROTOCOL", "CODE"]
    difficulty: int = 1
    summary: str = ""
    content_markdown: str = Field(alias="contentMarkdown")
    keywords: list[str] = Field(default_factory=list)
    quizzes: list[StructuredQuiz] = Field(default_factory=list)
    interview_question: StructuredInterview | None = Field(default=None, alias="interviewQuestion")
    source_url: str = Field(alias="sourceUrl")
    source_anchor: str | None = Field(default=None, alias="sourceAnchor")


class StructuredRecord(BaseModel):
    """structurize 阶段产物：原始块 + 结构化结果。"""

    chunk: Chunk
    node: StructuredNode
    degraded: bool = False
    structurizer: str = "rule"
    note: str = ""


class ValidatedCandidate(BaseModel):
    chunk_id: str
    doc_title: str
    section_title: str
    title: str
    category: str
    difficulty: int
    summary: str
    content_markdown: str
    node_key: str
    content_hash: str
    source_url: str
    source_anchor: str | None = None
    status: Literal["READY", "NEEDS_REVIEW", "DUPLICATE", "INVALID"] = "READY"
    warnings: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    duplicate_of: str | None = None
    degraded: bool = False
    structurizer: str = "rule"
    note: str = ""
    node: StructuredNode | None = None


class StageInfo(BaseModel):
    status: Literal["pending", "running", "success", "failed", "skipped"] = "pending"
    count: int = 0
    started_at: str | None = None
    finished_at: str | None = None
    error: str | None = None
    detail: dict[str, int] = Field(default_factory=dict)


class RunSummary(BaseModel):
    run_id: str
    source: str
    status: Literal["pending", "running", "success", "failed"] = "pending"
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)
    options: dict = Field(default_factory=dict)
    stages: dict[str, StageInfo] = Field(default_factory=dict)
    stats: dict[str, int] = Field(default_factory=dict)
    structurizer: str = "rule"
    degraded: bool = False
    error: str | None = None
