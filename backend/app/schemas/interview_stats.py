from datetime import datetime

from pydantic import BaseModel


class InterviewHistoryItemOut(BaseModel):
    id: str
    job_role: str
    status: str
    question_total: int
    answered: int
    # 跳过题数量；跳过题不计入 answered 与总分
    skipped_count: int = 0
    # 仅已结束且已评分的会话有分数
    total_score: int | None = None
    grade: str | None = None
    weak_count: int = 0
    scoring_mode: str | None = None
    created_at: datetime
    finished_at: datetime | None = None


class InterviewTrendPointOut(BaseModel):
    session_id: str
    score: int
    grade: str
    finished_at: datetime


class InterviewWeakAggregateOut(BaseModel):
    node_id: str
    title: str
    category: str
    score: int
    count: int


class InterviewStatsOut(BaseModel):
    total_sessions: int
    finished_sessions: int
    aborted_sessions: int = 0
    in_progress_sessions: int
    # 实际产生评分的已结束会话数；为 0 时下列均值/最高分均为 null
    scored_sessions: int
    average_score: float | None = None
    best_score: int | None = None
    latest: InterviewTrendPointOut | None = None
    trend: list[InterviewTrendPointOut] = []
    dimension_averages: dict[str, float] | None = None
    grade_counts: dict[str, int] = {}
    scoring_mode_counts: dict[str, int] = {}
    low_evidence_total: int = 0
    weak_nodes: list[InterviewWeakAggregateOut] = []
