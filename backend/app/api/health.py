from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db

router = APIRouter(tags=["health"])


def _mask_dsn(dsn: str) -> str:
    """隐藏连接串中的密码，避免出现在日志/响应里。"""
    if "@" not in dsn:
        return dsn
    head, tail = dsn.split("@", 1)
    if "://" not in head:
        return dsn
    scheme, creds = head.split("://", 1)
    user = creds.split(":", 1)[0]
    return f"{scheme}://{user}:***@{tail}"


@router.get("/health")
def health(db: Session = Depends(get_db)) -> dict:
    settings = get_settings()
    try:
        db.execute(text("SELECT 1"))
        db_status = "ok"
        db_error = None
    except Exception as exc:  # 数据库不可用时接口仍返回，便于前端判断
        db_status = "down"
        db_error = str(exc)

    return {
        "status": "ok" if db_status == "ok" else "degraded",
        "env": settings.app_env,
        "database": {
            "status": db_status,
            "dialect": db.bind.dialect.name if db.bind is not None else None,
            "url": _mask_dsn(settings.database_url),
            "error": db_error,
        },
    }
