"""结构化日志与请求上下文。

- 单行 JSON 日志，便于日志采集与按 request_id 串联；
- 每个请求分配 request_id（沿用调用方传入的 X-Request-ID），并回写响应头；
- 未捕获异常统一返回 JSON，携带 request_id，避免把堆栈泄漏给前端。
"""

from __future__ import annotations

import json
import logging
import sys
import time
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import get_settings

logger = logging.getLogger("dfsils.request")

# LogRecord 自带字段不进入业务附加字段
_STANDARD_ATTRS = set(vars(logging.LogRecord("", 0, "", 0, "", (), None)).keys()) | {
    "message",
    "asctime",
}


class JsonFormatter(logging.Formatter):
    """把日志记录渲染成单行 JSON。"""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for key, value in vars(record).items():
            if key not in _STANDARD_ATTRS and not key.startswith("_"):
                payload[key] = value
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_logging() -> None:
    """接管根日志输出；pytest 下保持原样，避免测试输出被日志淹没。"""
    if "pytest" in sys.modules:
        return
    settings = get_settings()
    root = logging.getLogger()
    if any(isinstance(handler.formatter, JsonFormatter) for handler in root.handlers):
        return
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root.handlers = [handler]
    root.setLevel(settings.log_level.upper())


def _request_id(request: Request) -> str:
    """优先复用调用方传入的追踪 ID，异常长度则重新生成。"""
    incoming = request.headers.get("X-Request-ID", "").strip()
    if 8 <= len(incoming) <= 64:
        return incoming
    return uuid4().hex[:12]


class RequestContextMiddleware(BaseHTTPMiddleware):
    """为每个请求记录结构化日志并注入 request_id。"""

    async def dispatch(self, request: Request, call_next) -> Response:
        request_id = _request_id(request)
        request.state.request_id = request_id
        started = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        if get_settings().request_log:
            logger.info(
                "http_request",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "duration_ms": duration_ms,
                },
            )
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Response-Time"] = f"{duration_ms}ms"
        return response


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """兜底异常处理：记录堆栈，只向前端返回错误码与追踪 ID。"""
    request_id = getattr(request.state, "request_id", "-")
    logger.error(
        "unhandled_error",
        exc_info=exc,
        extra={"request_id": request_id, "method": request.method, "path": request.url.path},
    )
    return JSONResponse(
        status_code=500,
        content={"detail": "服务器内部错误", "request_id": request_id},
    )
