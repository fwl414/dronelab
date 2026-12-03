"""AeroMind 学习计划的出入参。"""

from pydantic import BaseModel, Field


class StudyTaskOut(BaseModel):
    id: str
    # GOAL / PRACTICE / ACCEPTANCE
    kind: str
    text: str
    done: bool = False
    # 关联的可练习知识点；前端据此提供「去学习」入口
    node_id: str | None = None


class StudyWeekOut(BaseModel):
    week: int
    title: str
    deliverable: str
    note: str | None = None
    tasks: list[StudyTaskOut] = []
    completed: int = 0
    total: int = 0
    done: bool = False


class StudyDayOut(BaseModel):
    id: str
    day: str
    concept: str
    practice: str
    review: str
    done: bool = False


class StudyBasicOut(BaseModel):
    id: str
    text: str
    done: bool = False


class StudyMaterialOut(BaseModel):
    topic: str
    name: str
    url: str
    usage: str


class StudyPlanOut(BaseModel):
    title: str
    subtitle: str
    total_weeks: int
    xp_per_task: int
    completed: int
    total: int
    percent: float
    weeks: list[StudyWeekOut] = []
    daily: list[StudyDayOut] = []
    daily_terms: list[str] = []
    basics: list[StudyBasicOut] = []
    materials: list[StudyMaterialOut] = []
    boundaries: list[str] = []
    deferred: list[str] = []


class StudyTaskToggleIn(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    task_id: str = Field(min_length=1, max_length=64)
    completed: bool = True


class StudyTaskToggleOut(BaseModel):
    task_id: str
    completed: bool
    completed_count: int
    total: int
    percent: float
    xp_awarded: int
    user_xp: int
