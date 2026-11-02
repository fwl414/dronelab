from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class RoomCreate(BaseModel):
    """建房参数：可只选社区题，也可按需混入内置题库。"""

    entry_ids: list[str] = Field(default_factory=list, max_length=10)
    include_builtin: bool = False
    question_count: int = Field(default=5, ge=1, le=10)
    seconds_per_question: int = Field(default=20, ge=3, le=120)

    @field_validator("entry_ids")
    @classmethod
    def _dedupe(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))


class RoomParticipantOut(BaseModel):
    user_id: str
    username: str
    score: int
    correct_count: int
    total_ms: int
    connected: bool = False


class RoomRankingRow(BaseModel):
    rank: int
    user_id: str
    username: str
    score: int
    correct_count: int
    total_ms: int


class RoomOut(BaseModel):
    id: str
    host_id: str
    status: str
    question_source: str
    question_count: int
    seconds_per_question: int
    current_index: int
    participants: list[RoomParticipantOut]
    ranking: list[RoomRankingRow] = Field(default_factory=list)
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None
