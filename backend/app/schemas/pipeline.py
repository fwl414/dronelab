from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class PipelineRunRequest(BaseModel):
    source: str = "px4"
    limit: int = Field(default=10, ge=1, le=20)
    discover: bool = True
    structurizer: Literal["auto", "rule", "llm"] = "auto"


class ReviewActionIn(BaseModel):
    reviewer: str | None = None
    reason: str | None = None


class CandidateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    node_id: str
    node_key: str
    title: str
    category: str
    difficulty: int
    status: str
    review_status: str
    warnings: list[str] = Field(default_factory=list)
    source_url: str | None = None
    summary: str = ""
    quiz_count: int = 0
    has_interview: bool = False
    # 人工审核时指定的 3D 部件锚点；未匹配部件时为 None
    model_anchor: dict[str, Any] | None = None
    updated_at: datetime | None = None


class CandidateQuizOut(BaseModel):
    id: str
    question: str
    options: list[str]
    answer_index: int
    explanation: str | None = None


class CandidateInterviewOut(BaseModel):
    id: str
    question: str
    rubric_keywords: list[str]
    reference_answer: str | None = None
    follow_up_seeds: list[str]


class CandidateDetailOut(CandidateOut):
    content_markdown: str = ""
    quizzes: list[CandidateQuizOut] = Field(default_factory=list)
    interview_questions: list[CandidateInterviewOut] = Field(default_factory=list)


class AnchorIn(BaseModel):
    """3D 锚点入参；partId 为空表示只记录坐标、暂不绑定具体部件。"""

    model_config = ConfigDict(populate_by_name=True)

    part_id: str | None = Field(default=None, alias="partId", max_length=64)
    x: float
    y: float
    z: float

    def to_anchor(self) -> dict[str, Any]:
        anchor: dict[str, Any] = {"x": self.x, "y": self.y, "z": self.z}
        if self.part_id:
            anchor["partId"] = self.part_id
        return anchor


class AnchorPatchIn(BaseModel):
    """显式传 anchor=null 表示解除 3D 部件关联，避免漏传字段时误清空。"""

    anchor: AnchorIn | None = None


class BatchApproveOut(BaseModel):
    approved: int
    node_ids: list[str]
