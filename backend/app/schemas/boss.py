from pydantic import BaseModel, Field


class BossQuestionOut(BaseModel):
    quiz_id: str
    node_id: str
    node_title: str
    category: str
    category_label: str
    difficulty: int
    question: str
    options: list[str]


class BossProfileOut(BaseModel):
    id: str
    name: str
    subtitle: str
    description: str
    pass_line: int
    xp_per_correct: int
    clear_bonus_xp: int


class BossStateOut(BaseModel):
    defeated: bool
    attempts: int
    best_score: int
    cleared_at: str | None = None


class BossOut(BaseModel):
    boss: BossProfileOut
    questions: list[BossQuestionOut]
    state: BossStateOut
    # 题库不足时明确告知，前端不渲染开战按钮
    available: bool
    message: str | None = None


class BossAnswerIn(BaseModel):
    quiz_id: str = Field(min_length=1, max_length=64)
    selected_index: int = Field(ge=0)


class BossAttemptIn(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    boss_id: str = Field(default="boss_link_master", max_length=64)
    answers: list[BossAnswerIn] = Field(min_length=1, max_length=20)


class BossQuestionResultOut(BaseModel):
    quiz_id: str
    question: str
    selected_index: int
    answer_index: int
    correct: bool
    explanation: str | None = None


class BossAttemptOut(BaseModel):
    boss_id: str
    score: int
    correct_count: int
    total: int
    pass_line: int
    passed: bool
    first_clear: bool
    defeated: bool
    best_score: int
    xp_awarded: int
    bonus_xp: int
    details: list[BossQuestionResultOut]
    feedback: str
