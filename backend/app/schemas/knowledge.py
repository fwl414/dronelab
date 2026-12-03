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
    node_key: str | None = None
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


class KnowledgeLinkedNodeOut(BaseModel):
    """故障排查链上的相邻知识点：hops=1 为直接关系，2 为经原因中转。"""

    id: str
    title: str
    category: str
    difficulty: int
    hops: int = 1


class KnowledgeLinksOut(BaseModel):
    """某个知识点的现象 / 原因 / 处置 双向链接。

    roles 表示当前节点在链路中的角色（SYMPTOM / CAUSE / ACTION），
    其余四个列表是相邻节点；related 是不属于排查链的原理类知识点。
    """

    node_id: str
    roles: list[str] = []
    symptoms: list[KnowledgeLinkedNodeOut] = []
    causes: list[KnowledgeLinkedNodeOut] = []
    actions: list[KnowledgeLinkedNodeOut] = []
    related: list[KnowledgeLinkedNodeOut] = []


class KnowledgeChainNodeOut(BaseModel):
    id: str
    title: str
    category: str
    difficulty: int


class KnowledgeChainCauseOut(KnowledgeChainNodeOut):
    actions: list[KnowledgeChainNodeOut] = []


class KnowledgeChainOut(BaseModel):
    """总览视图里的一条完整排查链：现象 → 原因 → 处置。"""

    id: str
    symptom: KnowledgeChainNodeOut
    causes: list[KnowledgeChainCauseOut] = []


class KnowledgeChainsOut(BaseModel):
    total: int
    chains: list[KnowledgeChainOut] = []


class TroubleshootingNodeOut(BaseModel):
    id: str
    title: str
    category: str
    difficulty: int
    hops: int = 1


class TroubleshootingOut(BaseModel):
    """复用到导师引用与面试依据的排查线索：只含现象 / 原因 / 处置。"""

    node_id: str
    roles: list[str] = []
    symptoms: list[TroubleshootingNodeOut] = []
    causes: list[TroubleshootingNodeOut] = []
    actions: list[TroubleshootingNodeOut] = []
