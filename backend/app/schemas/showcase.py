from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class ShowcasePostCreate(BaseModel):
    """方案广场发布入参：标题、摘要、正文与不超过 5 个标签。"""

    title: str = Field(min_length=4, max_length=120)
    summary: str = Field(min_length=10, max_length=300)
    content: str = Field(min_length=20, max_length=4000)
    category: str = Field(default="GENERAL", min_length=2, max_length=32)
    tags: list[str] = Field(default_factory=list, max_length=5)

    @field_validator("tags")
    @classmethod
    def _clean_tags(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for tag in value:
            text = tag.strip()
            if not text:
                continue
            if len(text) > 16:
                raise ValueError("单个标签不能超过 16 个字符")
            if text not in cleaned:
                cleaned.append(text)
        return cleaned


class ShowcasePostOut(BaseModel):
    id: str
    author_id: str
    author_name: str
    title: str
    summary: str
    content: str
    category: str
    tags: list[str]
    like_count: int
    # 当前登录用户是否点过赞；未登录时恒为 False
    liked: bool = False
    created_at: datetime


class ShowcaseLikeOut(BaseModel):
    post_id: str
    liked: bool
    like_count: int


class ArenaOut(BaseModel):
    id: str
    title: str
    description: str
    category: str
    option_a_title: str
    option_a_detail: str
    option_b_title: str
    option_b_detail: str
    vote_a: int
    vote_b: int
    # 当前用户投过的一侧，未投票为 None
    voted_side: str | None = None
    status: str
    created_at: datetime


class ArenaVoteIn(BaseModel):
    side: Literal["A", "B"]


class ArenaVoteOut(BaseModel):
    match_id: str
    side: str
    vote_a: int
    vote_b: int


class CrashRecordCreate(BaseModel):
    """事故复盘发布入参：原因标签与损坏等级由前端固定枚举，服务端只做范围兜底。"""

    title: str = Field(min_length=4, max_length=120)
    aircraft: str = Field(min_length=2, max_length=64)
    cause_tag: str = Field(min_length=2, max_length=32)
    damage_level: int = Field(ge=1, le=4)
    loss_amount: int = Field(default=0, ge=0, le=10_000_000)
    description: str = Field(min_length=10, max_length=2000)
    lesson: str | None = Field(default=None, max_length=300)
    log_name: str | None = Field(default=None, max_length=120)
    log_ref: str | None = Field(default=None, max_length=120)


class CrashRecordOut(BaseModel):
    id: str
    author_id: str
    author_name: str
    title: str
    aircraft: str
    cause_tag: str
    damage_level: int
    loss_amount: int
    description: str
    lesson: str | None = None
    log_name: str | None = None
    log_ref: str | None = None
    created_at: datetime
