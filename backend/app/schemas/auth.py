from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.user import UserOut


class ClaimRequest(BaseModel):
    """认领账号：带 user_id 时绑定已有用户，否则按用户名查找或新建。"""

    user_id: str | None = Field(default=None, max_length=64)
    username: str = Field(min_length=2, max_length=64)
    email: str | None = Field(default=None, max_length=128)


class TokenRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    device_key: str = Field(min_length=16, max_length=256)


class AuthOut(BaseModel):
    """认领与换令牌共用：令牌 + 设备密钥 + 用户信息。"""

    token: str
    expires_in: int
    device_key: str | None = None
    user: UserOut


class MeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user: UserOut
    has_credential: bool
    credential_created_at: datetime | None = None
