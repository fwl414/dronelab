from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict


class QuizOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    question: str
    options: list[str]
    answer_index: int
    explanation: str | None = None


class InterviewQuestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    job_role: str
    difficulty: int
    question: str
    reference_answer: str | None = None


class KnowledgeNodeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    category: str
    difficulty: int
    model_anchor: dict[str, Any] | None = None
    content_markdown: str
    video_url: str | None = None
    source_url: str | None = None
    status: str
    updated_at: datetime


class KnowledgeNodeDetailOut(KnowledgeNodeOut):
    quizzes: list[QuizOut] = []
    interview_questions: list[InterviewQuestionOut] = []


class KnowledgeSearchHitOut(BaseModel):
    node_id: str
    node_key: str | None = None
    title: str
    category: str
    difficulty: int
    source_url: str | None = None
    snippet: str
    # 片段级引用：前端据此展示章节与字符定位，并可回查原文
    chunk_id: str | None = None
    section: str | None = None
    offset_start: int | None = None
    offset_end: int | None = None
    quote: str | None = None
    score: float
    rerank_score: float | None = None


class KnowledgeSearchOut(BaseModel):
    query: str
    total: int
    # hybrid：词法 + 本地向量；hybrid+embedding：接入外部 embedding
    rag_mode: str = "hybrid"
    hits: list[KnowledgeSearchHitOut] = []


class KnowledgeCitationOut(BaseModel):
    """按 chunk_id 回溯到的原文片段，供“引用定位”接口返回。"""

    chunk_id: str
    node_id: str
    node_key: str
    title: str
    category: str
    difficulty: int
    source_url: str | None = None
    section: str | None = None
    offset_start: int | None = None
    offset_end: int | None = None
    quote: str
    context: str
    permalink: str


class KnowledgeGraphNodeOut(BaseModel):
    """已发布知识点及其 3D 锚点、关联题目，供知识图谱对接使用。"""

    id: str
    title: str
    category: str
    difficulty: int
    model_anchor: dict[str, Any] | None = None
    quiz_ids: list[str] = []
    interview_question_ids: list[str] = []
    source_url: str | None = None


class KnowledgeGraphGroupOut(BaseModel):
    category: str
    total: int
    anchored: int


class KnowledgeGraphOut(BaseModel):
    total: int
    anchored: int
    groups: list[KnowledgeGraphGroupOut] = []
    nodes: list[KnowledgeGraphNodeOut] = []
