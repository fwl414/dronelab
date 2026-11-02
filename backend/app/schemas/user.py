from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, computed_field

XP_PER_LEVEL = 100


class UserCreate(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    email: str | None = Field(default=None, max_length=128)
    role: str = Field(default="LEARNER", max_length=32)


class XpGain(BaseModel):
    amount: int = Field(ge=1, le=500, description="本次获得的正向经验值")


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    username: str
    email: str | None = None
    role: str
    xp: int
    created_at: datetime

    @computed_field
    @property
    def level(self) -> int:
        """等级由 XP 派生，保持与前端 getLevelProgress 一致。"""
        return self.xp // XP_PER_LEVEL + 1
