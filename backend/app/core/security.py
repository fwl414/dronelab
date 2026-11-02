import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Any

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.models import User

bearer_scheme = HTTPBearer(auto_error=False)


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(status_code=401, detail=detail, headers={"WWW-Authenticate": "Bearer"})


def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _b64decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def hash_device_key(device_key: str) -> str:
    """device_key 为高熵随机串，直接 SHA-256 即可，无需慢哈希。"""
    return hashlib.sha256(device_key.encode("utf-8")).hexdigest()


def generate_device_key() -> str:
    return secrets.token_urlsafe(32)


def create_token(user_id: str, role: str, ttl_seconds: int | None = None) -> tuple[str, int]:
    """签发 HMAC-SHA256 令牌，返回 (token, expires_in 秒)。"""
    settings = get_settings()
    expires_in = settings.auth_token_ttl_hours * 3600 if ttl_seconds is None else ttl_seconds
    now = int(time.time())
    payload = {"sub": user_id, "role": role, "iat": now, "exp": now + expires_in}
    body = _b64encode(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    signature = hmac.new(settings.auth_secret.encode("utf-8"), body.encode("utf-8"), hashlib.sha256)
    return f"{body}.{_b64encode(signature.digest())}", expires_in


def decode_token(token: str) -> dict[str, Any]:
    """校验签名与过期时间，失败统一抛 401。"""
    settings = get_settings()
    try:
        body, signature = token.split(".", 1)
    except ValueError as exc:
        raise _unauthorized("令牌格式不正确") from exc

    expected = hmac.new(settings.auth_secret.encode("utf-8"), body.encode("utf-8"), hashlib.sha256).digest()
    try:
        provided = _b64decode(signature)
    except (ValueError, TypeError) as exc:
        raise _unauthorized("令牌签名无效") from exc
    if not hmac.compare_digest(expected, provided):
        raise _unauthorized("令牌签名无效")

    try:
        payload = json.loads(_b64decode(body))
    except (ValueError, TypeError) as exc:
        raise _unauthorized("令牌内容无法解析") from exc

    if not isinstance(payload, dict) or not payload.get("sub"):
        raise _unauthorized("令牌内容无法解析")
    if int(payload.get("exp", 0)) <= int(time.time()):
        raise _unauthorized("令牌已过期")
    return payload


def sync_admin_role(db: Session, user: User) -> User:
    """环境变量 ADMIN_USERNAMES 命中的用户，写回 role=ADMIN，避免手工改库。"""
    if user.username in get_settings().admin_username_set and user.role != "ADMIN":
        user.role = "ADMIN"
        db.commit()
        db.refresh(user)
    return user


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _unauthorized("缺少访问令牌")

    payload = decode_token(credentials.credentials)
    user = db.get(User, payload["sub"])
    if user is None:
        raise _unauthorized("令牌对应的用户不存在")
    return sync_admin_role(db, user)


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    """公开接口用：无令牌返回 None，带了无效令牌仍按 401 处理，避免脏请求被静默降级。"""
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None

    payload = decode_token(credentials.credentials)
    user = db.get(User, payload["sub"])
    if user is None:
        raise _unauthorized("令牌对应的用户不存在")
    return sync_admin_role(db, user)


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "ADMIN":
        raise HTTPException(status_code=403, detail="需要管理员权限")
    return user
