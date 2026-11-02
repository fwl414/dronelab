import io
import json
import urllib.error
import urllib.request

import pytest

from app.core.llm import (
    LLMClient,
    LLMError,
    LLMHTTPError,
    LLMSettings,
    LLMUnavailable,
    extract_json,
)


class FakeResponse:
    def __init__(self, payload: dict) -> None:
        self._payload = json.dumps(payload).encode("utf-8")

    def read(self) -> bytes:
        return self._payload

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *args) -> bool:
        return False


def chat_body(content: str) -> dict:
    return {"choices": [{"message": {"content": content}}]}


def test_missing_key_raises_unavailable(monkeypatch):
    monkeypatch.delenv("DFSILS_LLM_API_KEY", raising=False)
    monkeypatch.delenv("PIPELINE_LLM_API_KEY", raising=False)

    client = LLMClient()

    assert client.enabled is False
    with pytest.raises(LLMUnavailable):
        client.chat([{"role": "user", "content": "hi"}])


def test_extract_json_handles_fences_and_noise():
    assert extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert extract_json('说明文字 {"a": {"b": 2}} 结尾') == {"a": {"b": 2}}

    with pytest.raises(LLMError):
        extract_json("没有任何 JSON")
    with pytest.raises(LLMError):
        extract_json("[1, 2, 3]")


def test_chat_json_sends_openai_compatible_request(monkeypatch):
    captured: dict = {}

    def fake_urlopen(request, timeout):
        captured["url"] = request.full_url
        captured["body"] = json.loads(request.data.decode("utf-8"))
        captured["auth"] = request.headers.get("Authorization")
        captured["timeout"] = timeout
        return FakeResponse(chat_body('```json\n{"score": 88}\n```'))

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    settings = LLMSettings(
        api_key="test-key",
        base_url="http://llm.local/v1",
        model="demo-model",
        temperature=0.2,
        max_tokens=512,
        timeout=5.0,
        retries=0,
    )

    result = LLMClient(settings).chat_json([{"role": "user", "content": "hi"}])

    assert result == {"score": 88}
    assert captured["url"] == "http://llm.local/v1/chat/completions"
    assert captured["body"]["model"] == "demo-model"
    assert captured["body"]["max_tokens"] == 512
    assert captured["auth"] == "Bearer test-key"
    assert captured["timeout"] == 5.0


def test_network_error_retries_once_then_raises(monkeypatch):
    calls = {"count": 0}

    def fake_urlopen(request, timeout):  # noqa: ARG001
        calls["count"] += 1
        raise urllib.error.URLError("connection refused")

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    client = LLMClient(LLMSettings(api_key="k", retries=1))

    with pytest.raises(LLMError):
        client.chat([{"role": "user", "content": "hi"}])
    assert calls["count"] == 2


def test_http_400_is_not_retried(monkeypatch):
    calls = {"count": 0}

    def fake_urlopen(request, timeout):  # noqa: ARG001
        calls["count"] += 1
        raise urllib.error.HTTPError(
            request.full_url,
            400,
            "bad request",
            {},
            io.BytesIO(b'{"error": "invalid model"}'),
        )

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    client = LLMClient(LLMSettings(api_key="k", retries=2))

    with pytest.raises(LLMHTTPError) as excinfo:
        client.chat([{"role": "user", "content": "hi"}])
    assert excinfo.value.status == 400
    assert calls["count"] == 1


def test_non_json_reply_raises(monkeypatch):
    def fake_urlopen(request, timeout):  # noqa: ARG001
        return FakeResponse(chat_body("抱歉，我无法评分"))

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    client = LLMClient(LLMSettings(api_key="k", retries=0))

    with pytest.raises(LLMError):
        client.chat_json([{"role": "user", "content": "hi"}])
