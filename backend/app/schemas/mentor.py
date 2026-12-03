from pydantic import BaseModel, Field

from app.schemas.knowledge import TroubleshootingOut


class MentorCitationOut(BaseModel):
    node_id: str
    node_key: str | None = None
    title: str
    category: str
    snippet: str
    source_url: str | None = None
    # 片段级引用：章节、字符偏移与短引用，前端展示引用位置
    chunk_id: str | None = None
    section: str | None = None
    offset_start: int | None = None
    offset_end: int | None = None
    quote: str | None = None
    score: float
    rerank_score: float | None = None


class MentorInfoOut(BaseModel):
    suggestions: list[str]
    llm_enabled: bool


class MentorAskIn(BaseModel):
    question: str = Field(min_length=2, max_length=300)
    user_id: str | None = Field(default=None, max_length=64)


class MentorAskOut(BaseModel):
    question: str
    answer: str
    # llm：模型基于片段作答；retrieval：未接模型，返回知识库原文摘录
    mode: str
    citations: list[MentorCitationOut]
    low_evidence: bool
    suggestions: list[str]
    llm_enabled: bool
    # 首条引用若在排查链上，附带现象 / 原因 / 处置，前端可直接跳转
    troubleshooting: TroubleshootingOut | None = None
