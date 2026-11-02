from datetime import datetime

from pydantic import BaseModel


class ProgressNodeOut(BaseModel):
    """单个关卡的进度快照，解锁规则按分类内难度顺序推进。"""

    node_id: str
    title: str
    category: str
    difficulty: int
    # 首关默认解锁，其余关卡需上一关通关
    unlocked: bool
    # 该知识点的随堂练习全部答对即通关
    completed: bool
    quiz_total: int
    quiz_correct: int
    # 有过错题且尚未全部答对，星图与关卡页标为待巩固
    weak: bool


class MistakeOut(BaseModel):
    """错题本条目，来自黑匣子里答错的 QUIZ_ANSWER 记录。"""

    quiz_id: str
    node_id: str
    node_title: str
    question: str
    options: list[str]
    answer_index: int
    explanation: str | None
    wrong_count: int
    # 之后是否已经答对过（错题本保留历史，但标记为已订正）
    mastered: bool
    last_wrong_at: datetime
