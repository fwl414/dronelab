"""AI 导师流式作答：LLM SSE 解析、导师事件序列与 SSE 接口。"""

import io
import json
import urllib.error

import pytest
from sqlalchemy import select

import app.api.mentor as mentor_api
import app.core.llm as llm_module
from app.core.llm import (
    LLMClient,
    LLMError,
    LLMHTTPError,
    LLMSettings,
    LLMUnavailable,
)
from app.models import ActionLog
from app.services.mentor import STREAM_CHUNK_CHARS, stream_answer

QUESTION = "串口 UART 接线为什么要交叉"


class _FakeStreamResponse:
    """模拟 urlopen 返回的 SSE 响应：可迭代出字节行，并记录是否关闭。"""

    def __init__(self, lines: list[str]) -> None:
        self._lines = [line.encode("utf-8") for line in lines]
        self.closed = False

    def __iter__(self):
        return iter(self._lines)

    def close(self) -> None:
        self.closed = True


class _FakeStreamClient:
    """只实现 stream_answer 需要的 enabled / chat_stream 两个入口。"""

    enabled = True

    def __init__(self, chunks: list[str] | None = None, error: Exception | None = None) -> None:
        self.chunks = chunks or []
        self.error = error
        self.calls: list[list[dict[str, str]]] = []

    def chat_stream(self, messages, **kwargs):  # noqa: ANN001
        self.calls.append(messages)
        for chunk in self.chunks:
            yield chunk
        if self.error is not None:
            raise self.error


def _parse_sse(text: str) -> list[tuple[str, dict]]:
    frames: list[tuple[str, dict]] = []
    for block in text.strip().split("\n\n"):
        event = "message"
        data_lines: list[str] = []
        for line in block.split("\n"):
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            frames.append((event, json.loads("\n".join(data_lines))))
    return frames


def _client(api_key: str = "test-key") -> LLMClient:
    return LLMClient(
        LLMSettings(api_key=api_key, base_url="http://llm.test/v1", model="test-model")
    )


def test_post_stream_parses_delta_content_and_stops_on_done(monkeypatch):
    response = _FakeStreamResponse(
        [
            "data: {\"choices\":[{\"delta\":{\"content\":\"串口\"}}]}\n",
            "\n",
            ": keep-alive\n",
            "data: {\"choices\":[{\"delta\":{\"content\":\"必须交叉\"}}]}\n",
            "data: {\"choices\":[{\"delta\":{}}]}\n",
            "data: not-json\n",
            "data: [DONE]\n",
            "data: {\"choices\":[{\"delta\":{\"content\":\"不应出现\"}}]}\n",
        ]
    )
    captured: list[object] = []

    def fake_urlopen(request, timeout):  # noqa: ANN001
        captured.append(request)
        return response

    monkeypatch.setattr(llm_module.urllib.request, "urlopen", fake_urlopen)

    chunks = list(_client().chat_stream([{"role": "user", "content": "你好"}]))

    assert chunks == ["串口", "必须交叉"]
    assert response.closed is True
    payload = json.loads(captured[0].data)  # type: ignore[attr-defined]
    assert payload["stream"] is True
    assert payload["model"] == "test-model"
    assert captured[0].full_url == "http://llm.test/v1/chat/completions"  # type: ignore[attr-defined]


def test_chat_stream_without_key_raises_unavailable():
    client = _client(api_key="")

    with pytest.raises(LLMUnavailable):
        list(client.chat_stream([{"role": "user", "content": "你好"}]))


def test_post_stream_wraps_http_error(monkeypatch):
    def fake_urlopen(request, timeout):  # noqa: ANN001
        raise urllib.error.HTTPError(
            request.full_url, 401, "Unauthorized", {}, io.BytesIO(b"unauthorized")
        )

    monkeypatch.setattr(llm_module.urllib.request, "urlopen", fake_urlopen)

    with pytest.raises(LLMHTTPError) as excinfo:
        list(_client().chat_stream([{"role": "user", "content": "你好"}]))

    assert excinfo.value.status == 401


def test_stream_answer_emits_meta_delta_done(seeded):
    fake = _FakeStreamClient(chunks=["串口必须", "交叉接线 [1]。"])

    events = list(stream_answer(seeded, QUESTION, client=fake))

    assert [event for event, _ in events] == ["meta", "delta", "delta", "done"]
    meta = events[0][1]
    assert meta["mode"] == "llm"
    assert meta["low_evidence"] is False
    assert meta["llm_enabled"] is True
    assert meta["citations"][0]["node_id"] == "kn_1"
    assert [data["text"] for event, data in events if event == "delta"] == [
        "串口必须",
        "交叉接线 [1]。",
    ]
    done = events[-1][1]
    assert done["answer"] == "串口必须交叉接线 [1]。"
    assert done["mode"] == "llm"
    assert done["degraded"] is False
    # 注入给模型的片段里必须带编号，模型才能引用 [1]
    assert "[1] 《串口与 FT232RL 转接》" in fake.calls[0][1]["content"]


def test_stream_answer_without_llm_chunks_retrieval_excerpt(seeded):
    events = list(stream_answer(seeded, QUESTION))

    names = [event for event, _ in events]
    assert names[0] == "meta"
    assert names[-1] == "done"
    assert set(names[1:-1]) == {"delta"}
    meta = events[0][1]
    assert meta["mode"] == "retrieval"
    assert meta["llm_enabled"] is False
    deltas = [data["text"] for event, data in events if event == "delta"]
    assert all(len(chunk) <= STREAM_CHUNK_CHARS for chunk in deltas)
    done = events[-1][1]
    assert done["answer"].startswith("当前未接入大模型")
    assert "《串口与 FT232RL 转接》" in done["answer"]
    assert done["degraded"] is False


def test_stream_answer_llm_failure_falls_back_to_retrieval(seeded):
    fake = _FakeStreamClient(error=LLMError("boom"))

    events = list(stream_answer(seeded, QUESTION, client=fake))

    done = events[-1][1]
    assert done["mode"] == "retrieval"
    assert done["degraded"] is True
    assert done["answer"].startswith("当前未接入大模型")
    deltas = [data["text"] for event, data in events if event == "delta"]
    assert all(len(chunk) <= STREAM_CHUNK_CHARS for chunk in deltas)


def test_stream_answer_keeps_partial_output_when_llm_breaks(seeded):
    fake = _FakeStreamClient(chunks=["串口必须"], error=LLMError("中途断开"))

    events = list(stream_answer(seeded, QUESTION, client=fake))

    done = events[-1][1]
    assert done["mode"] == "llm"
    assert done["degraded"] is True
    assert done["answer"] == "串口必须"
    # 已经推出去的内容不能撤回，done 里的 answer 必须与 delta 一致
    assert "".join(data["text"] for event, data in events if event == "delta") == "串口必须"


def test_stream_answer_replaces_blank_llm_output(seeded):
    fake = _FakeStreamClient(chunks=["   "])

    events = list(stream_answer(seeded, QUESTION, client=fake))

    done = events[-1][1]
    assert done["mode"] == "retrieval"
    assert done["degraded"] is True
    assert done["answer"].startswith("当前未接入大模型")


def test_stream_answer_skips_llm_without_evidence(seeded):
    fake = _FakeStreamClient(chunks=["不该出现的模型回答"])

    events = list(stream_answer(seeded, "zzzzz qqqqq", client=fake))

    meta = events[0][1]
    assert meta["mode"] == "retrieval"
    assert meta["low_evidence"] is True
    done = events[-1][1]
    assert done["answer"].startswith("知识库里暂时没有")
    assert fake.calls == []


def test_stream_endpoint_delivers_sse_and_logs(client, seeded):
    response = client.post(
        "/api/ai/mentor/ask/stream", json={"question": QUESTION, "user_id": "u_1"}
    )

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.headers["cache-control"] == "no-cache"
    frames = _parse_sse(response.text)
    names = [event for event, _ in frames]
    assert names[0] == "meta"
    assert names[-1] == "done"
    assert set(names[1:-1]) == {"delta"}
    done = frames[-1][1]
    assert done["answer"] == "".join(
        data["text"] for event, data in frames if event == "delta"
    ).strip()

    log = seeded.scalars(select(ActionLog).where(ActionLog.action_type == "MENTOR_ASK")).one()
    assert log.user_id == "u_1"
    assert log.payload["mode"] == "retrieval"
    assert log.payload["citationNodeIds"] == ["kn_1"]


def test_stream_endpoint_without_user_skips_log(client, seeded):
    response = client.post("/api/ai/mentor/ask/stream", json={"question": QUESTION})

    assert response.status_code == 200
    assert list(seeded.scalars(select(ActionLog))) == []


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        ({"question": QUESTION, "user_id": "u_x"}, 404),
        ({"question": "   ", "user_id": "u_1"}, 422),
    ],
)
def test_stream_endpoint_rejects_invalid_request(client, seeded, payload, status):
    response = client.post("/api/ai/mentor/ask/stream", json=payload)

    assert response.status_code == status


def test_stream_endpoint_turns_unexpected_error_into_event(client, seeded, monkeypatch):
    def boom(db, question, **kwargs):  # noqa: ANN001
        raise RuntimeError("检索层崩溃")
        yield  # pragma: no cover - 保持生成器签名

    monkeypatch.setattr(mentor_api, "stream_answer", boom)

    response = client.post(
        "/api/ai/mentor/ask/stream", json={"question": QUESTION, "user_id": "u_1"}
    )

    frames = _parse_sse(response.text)
    assert [event for event, _ in frames] == ["error", "done"]
    assert frames[0][1]["detail"] == "导师暂时无法作答，请稍后重试"
    assert frames[1][1]["ok"] is False
    assert list(seeded.scalars(select(ActionLog))) == []
