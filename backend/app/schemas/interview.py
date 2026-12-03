from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.knowledge import InterviewQuestionOut, TroubleshootingNodeOut


class InterviewTroubleshootingOut(BaseModel):
    """面试复盘用的排查线索；沿用面试接口的驼峰风格，不带 nodeId。"""

    roles: list[str] = []
    symptoms: list[TroubleshootingNodeOut] = []
    causes: list[TroubleshootingNodeOut] = []
    actions: list[TroubleshootingNodeOut] = []


class InterviewSessionCreate(BaseModel):
    user_id: str
    job_role: str = Field(default="FLIGHT_CONTROL_ENGINEER", max_length=64)
    question_count: int = Field(default=5, ge=1, le=10)


class InterviewAnswer(BaseModel):
    answer: str = Field(min_length=1, max_length=4000)


class RagEvidenceOut(BaseModel):
    node_id: str
    node_key: str | None = None
    title: str
    category: str
    difficulty: int
    source_url: str | None = None
    snippet: str
    # 片段级引用：前端据此展示章节与字符定位
    chunk_id: str | None = None
    section: str | None = None
    offset_start: int | None = None
    offset_end: int | None = None
    quote: str | None = None
    score: float
    rerank_score: float | None = None


class InterviewTurnOut(BaseModel):
    question_id: str
    question: str
    answer: str
    score: int | None = None
    dimensions: dict[str, float] | None = None
    follow_up: str | None = None
    hits: list[str] = []
    misses: list[str] = []
    feedback: str | None = None
    sources: list[str] = []
    evidence: list[RagEvidenceOut] = []
    low_evidence: bool = False
    follow_up_answers: list[str] = []
    pending: bool = False
    mode: str | None = None
    # 本次依据召回实际使用的检索模式（hybrid / hybrid+embedding）
    rag_mode: str | None = None
    # ANSWERED / SKIPPED；跳过题不计分，但仍保留在 turns 里便于回看
    status: str = "ANSWERED"
    skip_reason: str | None = None
    skipped_at: datetime | None = None
    answered_at: datetime | None = None
    # 追问未答就跳过（例如超时或手动跳过追问）
    follow_up_skipped: bool = False


class InterviewSessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    job_role: str
    status: str
    question_ids: list[str]
    turn_index: int
    turns: list[InterviewTurnOut]
    total_score: float
    created_at: datetime
    finished_at: datetime | None = None
    next_question: InterviewQuestionOut | None = None
    # 当前是否有待回答的追问；前端据此把输入框切到追问语境
    pending_follow_up: str | None = None


class InterviewReportQuestionOut(BaseModel):
    questionId: str
    question: str
    answer: str
    score: int
    hits: list[str] = []
    misses: list[str] = []
    feedback: str | None = None
    sources: list[str] = []
    evidence: list[RagEvidenceOut] = []
    lowEvidence: bool = False
    followUpAnswers: list[str] = []
    dimension: str
    # 首条依据若在排查链上，附带现象 / 原因 / 处置，便于复盘时直接跳转
    troubleshooting: InterviewTroubleshootingOut | None = None


class InterviewWeakNodeOut(BaseModel):
    nodeId: str
    title: str
    category: str
    score: int


class InterviewSkippedQuestionOut(BaseModel):
    questionId: str
    question: str
    skipReason: str | None = None
    skippedAt: datetime | None = None


class InterviewReportOut(BaseModel):
    sessionId: str
    jobRole: str
    status: str
    totalScore: int
    grade: str
    dimensions: dict[str, float]
    perQuestion: list[InterviewReportQuestionOut]
    weakNodes: list[InterviewWeakNodeOut]
    recommendations: list[str]
    degraded: bool
    scoringMode: str
    ragMode: str = "hybrid"
    lowEvidenceCount: int = 0
    # 跳过题不计入总分，但单独列出，避免把「没答」当成 0 分
    skippedCount: int = 0
    skippedQuestions: list[InterviewSkippedQuestionOut] = []
    scoringNote: str
    finishedAt: datetime | None = None
