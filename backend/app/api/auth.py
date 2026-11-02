import hmac
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    create_token,
    generate_device_key,
    get_current_user,
    hash_device_key,
    sync_admin_role,
)
from app.models import User, UserCredential
from app.models.knowledge import utcnow
from app.schemas.auth import AuthOut, ClaimRequest, MeOut, TokenRequest
from app.schemas.user import UserOut

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/claim", response_model=AuthOut, status_code=201)
def claim_device(payload: ClaimRequest, db: Session = Depends(get_db)) -> AuthOut:
    """首次认领账号并下发 device_key；同一账号只能认领一次。"""
    if payload.user_id:
        user = db.get(User, payload.user_id)
        if user is None:
            raise HTTPException(status_code=404, detail=f"用户 {payload.user_id} 不存在")
        if user.username != payload.username:
            raise HTTPException(status_code=409, detail="用户名与用户 ID 不匹配")
    else:
        user = db.scalar(select(User).where(User.username == payload.username))
        if user is None:
            if payload.email and db.scalar(select(User.id).where(User.email == payload.email)):
                raise HTTPException(status_code=409, detail=f"邮箱 {payload.email} 已被占用")
            user = User(id=f"u_{uuid4().hex[:8]}", username=payload.username, email=payload.email)
            db.add(user)
            db.commit()
            db.refresh(user)

    if db.get(UserCredential, user.id) is not None:
        raise HTTPException(status_code=409, detail="该用户已完成认领，请使用 device_key 换取令牌")

    device_key = generate_device_key()
    db.add(UserCredential(user_id=user.id, device_key_hash=hash_device_key(device_key)))
    db.commit()

    sync_admin_role(db, user)
    token, expires_in = create_token(user.id, user.role)
    return AuthOut(
        token=token,
        expires_in=expires_in,
        device_key=device_key,
        user=UserOut.model_validate(user),
    )


@router.post("/token", response_model=AuthOut)
def issue_token(payload: TokenRequest, db: Session = Depends(get_db)) -> AuthOut:
    """凭证换令牌：user_id + device_key → 新的访问令牌。"""
    user = db.get(User, payload.user_id)
    credential = db.get(UserCredential, payload.user_id)
    if (
        user is None
        or credential is None
        or not hmac.compare_digest(credential.device_key_hash, hash_device_key(payload.device_key))
    ):
        raise HTTPException(
            status_code=401,
            detail="用户 ID 或设备密钥不正确",
            headers={"WWW-Authenticate": "Bearer"},
        )

    credential.last_used_at = utcnow()
    db.commit()

    sync_admin_role(db, user)
    token, expires_in = create_token(user.id, user.role)
    return AuthOut(token=token, expires_in=expires_in, user=UserOut.model_validate(user))


@router.get("/me", response_model=MeOut)
def read_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> MeOut:
    credential = db.get(UserCredential, user.id)
    return MeOut(
        user=UserOut.model_validate(user),
        has_credential=credential is not None,
        credential_created_at=credential.created_at if credential is not None else None,
    )
