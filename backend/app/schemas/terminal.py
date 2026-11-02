from pydantic import BaseModel, Field


class TerminalTaskOut(BaseModel):
    id: str
    title: str
    hint: str
    solved: bool


class TerminalStatusOut(BaseModel):
    hostname: str
    user: str
    cwd: str
    intro: str
    tasks: list[TerminalTaskOut]
    completed: int
    total_tasks: int


class TerminalRunIn(BaseModel):
    command: str = Field(min_length=1, max_length=200)
    user_id: str | None = Field(default=None, max_length=64)


class TerminalRunOut(BaseModel):
    command: str
    stdout: str
    stderr: str
    exit_code: int
    cwd: str
    # 本次命令之后任务单的完整完成状态，前端可直接刷新左侧勾选
    solved_task_ids: list[str]
    # 本次新完成的任务，用于提示“任务达成”
    newly_solved_task_ids: list[str]
    xp_awarded: int
    # 是否在本轮触发“全部任务完成”奖励
    bonus_awarded: bool
    completed: int
    total_tasks: int
