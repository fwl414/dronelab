from pydantic import BaseModel


class BadgeOut(BaseModel):
    code: str
    name: str
    description: str
    requirement: str
    icon: str
    target: int
    progress: int
    earned: bool


class BadgeListOut(BaseModel):
    badges: list[BadgeOut]
    earned_count: int
    total: int
