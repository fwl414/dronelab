"""结构化日志与请求上下文的单元测试（直接构造最小应用，不依赖业务路由）。"""

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.observability import RequestContextMiddleware, unhandled_exception_handler
from app.core.observability import JsonFormatter


def _app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(RequestContextMiddleware)
    app.add_exception_handler(Exception, unhandled_exception_handler)

    @app.get("/ping")
    def ping() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/boom")
    def boom() -> dict[str, bool]:
        raise RuntimeError("boom")

    return app


def test_request_id_generated_and_echoed() -> None:
    client = TestClient(_app())
    response = client.get("/ping")
    assert response.status_code == 200
    request_id = response.headers["X-Request-ID"]
    assert len(request_id) == 12
    assert "X-Response-Time" in response.headers


def test_incoming_request_id_is_reused() -> None:
    client = TestClient(_app())
    response = client.get("/ping", headers={"X-Request-ID": "trace-abc-123"})
    assert response.headers["X-Request-ID"] == "trace-abc-123"


def test_unhandled_error_returns_json_with_request_id() -> None:
    client = TestClient(_app(), raise_server_exceptions=False)
    response = client.get("/boom", headers={"X-Request-ID": "trace-500"})
    assert response.status_code == 500
    body = response.json()
    assert body == {"detail": "服务器内部错误", "request_id": "trace-500"}


def test_json_formatter_keeps_extra_fields() -> None:
    import logging

    record = logging.LogRecord(
        name="dfsils.request",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="http_request",
        args=(),
        exc_info=None,
    )
    record.request_id = "abc123"
    record.status = 200
    payload = JsonFormatter().format(record)
    assert '"message": "http_request"' in payload
    assert '"request_id": "abc123"' in payload
    assert '"status": 200' in payload
    assert '"level": "INFO"' in payload
