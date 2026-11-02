from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class ActionLogCreate(BaseModel):
    user_id: str
    session_id: str = Field(max_length=64)
    action_type: str = Field(max_length=32, description="如 WIRE_CONNECT / PARAM_SET / CMD_RUN")
    payload: dict[str, Any] = Field(default_factory=dict)
    timestamp: datetime | None = Field(default=None, description="缺省用服务端当前时间")


class ActionLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    session_id: str
    action_type: str
    payload: dict[str, Any]
    timestamp: datetime
