from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class EntryCreate(BaseModel):
    """社区题目创建/编辑入参；编辑后一律回到待审状态。"""

    title: str = Field(min_length=4, max_length=120)
    category: str = Field(default="GENERAL", min_length=2, max_length=32)
    # 可选：绑定知识库节点，作答后可回链到对应知识点
    node_key: str | None = Field(default=None, max_length=120)
    difficulty: int = Field(default=1, ge=1, le=5)
    question: str = Field(min_length=4, max_length=500)
    options: list[str] = Field(min_length=2, max_length=6)
    answer_index: int = Field(ge=0, le=5)
    explanation: str | None = Field(default=None, max_length=500)

    @field_validator("options")
    @classmethod
    def _validate_options(cls, value: list[str]) -> list[str]:
        cleaned = [option.strip() for option in value]
        if any(not option or len(option) > 120 for option in cleaned):
            raise ValueError("每个选项需为 1-120 个字符")
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("选项内容不能重复")
        return cleaned

    @model_validator(mode="after")
    def _validate_answer(self) -> "EntryCreate":
        if self.answer_index >= len(self.options):
            raise ValueError(f"answer_index 超出范围，本题共 {len(self.options)} 个选项")
        return self


class EntryOut(BaseModel):
    """公开视图不含正确答案与解析，避免直接从前端拿到答案。"""

    id: str
    author_id: str
    author_name: str
    title: str
    category: str
    node_key: str | None = None
    difficulty: int
    question: str
    options: list[str]
    status: str
    review_note: str | None = None
    play_count: int
    correct_count: int
    like_count: int
    created_at: datetime
    published_at: datetime | None = None


class EntryAdminOut(EntryOut):
    answer_index: int
    explanation: str | None = None


class PlayRequest(BaseModel):
    selected_index: int = Field(ge=0, le=5)


class PlayResult(BaseModel):
    entry_id: str
    selected_index: int
    answer_index: int
    correct: bool
    explanation: str | None = None
    xp_awarded: int
    already_credited: bool
    play_count: int


class LikeResult(BaseModel):
    entry_id: str
    liked: bool
    like_count: int


class ReportCreate(BaseModel):
    reason: str = Field(min_length=2, max_length=32, description="如 SPAM / WRONG_ANSWER / COPYRIGHT")
    detail: str | None = Field(default=None, max_length=200)


class ReportOut(BaseModel):
    id: str
    entry_id: str
    entry_title: str
    reporter_id: str
    reason: str
    detail: str | None = None
    status: str
    created_at: datetime


class ReviewAction(BaseModel):
    action: Literal["approve", "reject"]
    note: str | None = Field(default=None, max_length=200)


class ReportAction(BaseModel):
    action: Literal["dismiss", "remove"]


class LeaderboardRow(BaseModel):
    user_id: str
    username: str
    correct_count: int
    xp: int
