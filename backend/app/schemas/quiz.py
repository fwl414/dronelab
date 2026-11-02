from pydantic import BaseModel, ConfigDict, Field

# 练习题对外模型：刻意不返回 answer_index，正确答案只在服务端判卷后下发


class QuizOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    node_id: str
    question: str
    options: list[str]


class QuizAttemptCreate(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    selected_index: int = Field(ge=0, description="用户选择的选项下标，从 0 开始")


class QuizAttemptOut(BaseModel):
    quiz_id: str
    node_id: str
    selected_index: int
    answer_index: int
    correct: bool
    explanation: str | None
    xp_awarded: int
    # 该题此前是否已经加过分（首次答对才计 XP）
    already_credited: bool
