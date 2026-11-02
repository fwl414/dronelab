from pydantic import BaseModel, Field


class BugCheckOut(BaseModel):
    id: str
    label: str
    # 未执行过检查时不下发回显，避免绕过排查直接看线索
    output: str | None = None
    clue: bool = False


class BugCauseOut(BaseModel):
    id: str
    label: str


class BugScenarioOut(BaseModel):
    id: str
    title: str
    category: str
    category_label: str
    difficulty: int
    symptom: str
    hint: str
    checks: list[BugCheckOut]
    causes: list[BugCauseOut]
    solved: bool


class BugcatcherOut(BaseModel):
    scenarios: list[BugScenarioOut]
    solved_count: int
    total: int
    xp_per_scenario: int


class BugCheckIn(BaseModel):
    scenario_id: str = Field(min_length=1, max_length=64)
    check_id: str = Field(min_length=1, max_length=64)
    user_id: str | None = Field(default=None, max_length=64)


class BugCheckResultOut(BaseModel):
    scenario_id: str
    check_id: str
    label: str
    output: str
    clue: bool


class BugDiagnoseIn(BaseModel):
    scenario_id: str = Field(min_length=1, max_length=64)
    cause_id: str = Field(min_length=1, max_length=64)
    user_id: str = Field(min_length=1, max_length=64)


class BugDiagnoseOut(BaseModel):
    scenario_id: str
    cause_id: str
    correct: bool
    answer_cause_id: str
    answer_label: str
    explanation: str
    fix: str
    xp_awarded: int
    first_solved: bool
    solved: bool
    attempts: int
