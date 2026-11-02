from pydantic import BaseModel, Field


class WiringPortOut(BaseModel):
    id: str
    label: str
    # 沙盘画布坐标（0–100 百分比），前端按比例绘制引脚与连线
    x: float
    y: float


class WiringTaskOut(BaseModel):
    id: str
    title: str
    scenario: str
    hint: str
    left_label: str
    right_label: str
    left_ports: list[WiringPortOut]
    right_ports: list[WiringPortOut]
    # 设计要求保持悬空的引脚（不参与任何正确连线）
    floating_ports: list[WiringPortOut]
    # 该用户已经接对的对子（无序），用于刷新后恢复沙盘状态
    connected_pairs: list[list[str]]
    completed: bool
    total_pairs: int


class WiringValidateIn(BaseModel):
    task_id: str = Field(min_length=1, max_length=64)
    start_port: str = Field(min_length=1, max_length=64)
    end_port: str = Field(min_length=1, max_length=64)
    # 不带用户时只判卷不加分，方便匿名试玩
    user_id: str | None = Field(default=None, min_length=1, max_length=64)


class WiringValidateOut(BaseModel):
    task_id: str
    correct: bool
    feedback: str
    xp_awarded: int
    task_completed: bool
    connected_pairs: list[list[str]]
    total_pairs: int
