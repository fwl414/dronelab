"""统一 LLM 适配层（OpenAI 兼容 /chat/completions）。

约定：
- 配置同时读取 `DFSILS_LLM_*` 与 `PIPELINE_LLM_*`，前者优先，方便业务侧与管道共用一份 key；
- 未配置 API Key 时 `enabled=False`，由调用方显式降级，绝不伪造模型结论；
- 网络错误与 5xx 按 `retries` 重试，4xx（408/429 除外）直接失败；
- `chat_json` 只负责剥离代码块围栏并解析 JSON，不做业务字段校验。
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

# 本模块的配置直接读 os.getenv，不经过 pydantic Settings；
# 这里显式把 backend/.env 载入进程环境，否则后端与管道都读不到 Key
load_dotenv(Path(__file__).resolve().parents[2] / ".env", override=False)


class LLMUnavailable(RuntimeError):
    """未配置 API Key，或模型服务明确不可用。"""


class LLMError(RuntimeError):
    """调用失败（网络、响应结构或内容解析）。"""


class LLMHTTPError(LLMError):
    """HTTP 层失败，保留状态码供重试策略判断。"""

    def __init__(self, status: int, detail: str) -> None:
        super().__init__(f"LLM HTTP {status}: {detail}")
        self.status = status
        self.detail = detail


def _env(primary: str, alias: str, default: str) -> str:
    return os.getenv(primary, "").strip() or os.getenv(alias, "").strip() or default


def _env_float(primary: str, alias: str, default: float) -> float:
    raw = os.getenv(primary) or os.getenv(alias)
    try:
        return float(raw) if raw is not None else default
    except (TypeError, ValueError):
        return default


def _env_int(primary: str, alias: str, default: int) -> int:
    raw = os.getenv(primary) or os.getenv(alias)
    try:
        return int(raw) if raw is not None else default
    except (TypeError, ValueError):
        return default


@dataclass(frozen=True)
class LLMSettings:
    """默认从环境变量构造；显式传参时以传参为准（便于测试与多模型切换）。"""

    api_key: str = field(default_factory=lambda: _env("DFSILS_LLM_API_KEY", "PIPELINE_LLM_API_KEY", ""))
    base_url: str = field(
        default_factory=lambda: _env(
            "DFSILS_LLM_BASE_URL", "PIPELINE_LLM_BASE_URL", "https://api.openai.com/v1"
        )
    )
    model: str = field(
        default_factory=lambda: _env("DFSILS_LLM_MODEL", "PIPELINE_LLM_MODEL", "gpt-4o-mini")
    )
    temperature: float = field(
        default_factory=lambda: _env_float("DFSILS_LLM_TEMPERATURE", "PIPELINE_LLM_TEMPERATURE", 0.2)
    )
    max_tokens: int = field(
        default_factory=lambda: _env_int("DFSILS_LLM_MAX_TOKENS", "PIPELINE_LLM_MAX_TOKENS", 2000)
    )
    timeout: float = field(
        default_factory=lambda: _env_float("DFSILS_LLM_TIMEOUT", "PIPELINE_LLM_TIMEOUT", 60.0)
    )
    # 设计文档 4.11：超时/5xx 重试 1 次后降级
    retries: int = field(
        default_factory=lambda: _env_int("DFSILS_LLM_RETRIES", "PIPELINE_LLM_RETRIES", 1)
    )

    @property
    def enabled(self) -> bool:
        return bool(self.api_key)


def extract_json(text: str) -> dict[str, Any]:
    """从模型回复中提取首个 JSON 对象；兼容 ```json 围栏与前后解释文字。"""
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise LLMError("响应中没有 JSON 对象")
    try:
        data = json.loads(cleaned[start : end + 1])
    except json.JSONDecodeError as exc:
        raise LLMError(f"JSON 解析失败: {exc}") from exc
    if not isinstance(data, dict):
        raise LLMError("JSON 顶层不是对象")
    return data


class LLMClient:
    """最小 OpenAI 兼容客户端；只提供本系统需要的 chat / chat_json 两个入口。"""

    def __init__(self, settings: LLMSettings | None = None) -> None:
        self.settings = settings or LLMSettings()

    @property
    def enabled(self) -> bool:
        return self.settings.enabled

    def _post(self, payload: dict[str, Any]) -> str:
        request = urllib.request.Request(
            f"{self.settings.base_url.rstrip('/')}/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.settings.api_key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.settings.timeout) as response:
                body = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:300]
            raise LLMHTTPError(exc.code, detail) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise LLMError(f"LLM 网络错误: {exc}") from exc
        try:
            content = body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise LLMError(f"LLM 响应缺少 choices/message: {exc}") from exc
        if not isinstance(content, str):
            raise LLMError("LLM 响应 content 不是字符串")
        return content

    def _post_stream(self, payload: dict[str, Any]) -> Iterator[str]:
        """读取 OpenAI 兼容的流式 SSE，逐块产出 delta.content。

        流式请求不做重试：一旦已经向调用方输出内容，重放会重复吐字。
        """
        request = urllib.request.Request(
            f"{self.settings.base_url.rstrip('/')}/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.settings.api_key}",
                "Accept": "text/event-stream",
            },
            method="POST",
        )
        try:
            response = urllib.request.urlopen(request, timeout=self.settings.timeout)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:300]
            raise LLMHTTPError(exc.code, detail) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise LLMError(f"LLM 网络错误: {exc}") from exc

        try:
            for raw_line in response:
                line = raw_line.decode("utf-8", errors="replace").strip()
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    body = json.loads(data)
                except json.JSONDecodeError:
                    continue
                choices = body.get("choices") or []
                if not choices:
                    continue
                delta = choices[0].get("delta") or {}
                content = delta.get("content")
                if isinstance(content, str) and content:
                    yield content
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise LLMError(f"LLM 流式读取失败: {exc}") from exc
        finally:
            response.close()

    def chat_stream(
        self,
        messages: list[dict[str, str]],
        *,
        temperature: float | None = None,
        max_tokens: int | None = None,
        model: str | None = None,
    ) -> Iterator[str]:
        """流式对话：逐块产出文本，调用方边收边渲染。"""
        if not self.enabled:
            raise LLMUnavailable("未配置 LLM API Key，无法调用模型")

        payload = {
            "model": model or self.settings.model,
            "temperature": self.settings.temperature if temperature is None else temperature,
            "max_tokens": self.settings.max_tokens if max_tokens is None else max_tokens,
            "messages": messages,
            "stream": True,
        }
        yield from self._post_stream(payload)

    def chat(
        self,
        messages: list[dict[str, str]],
        *,
        temperature: float | None = None,
        max_tokens: int | None = None,
        model: str | None = None,
    ) -> str:
        if not self.enabled:
            raise LLMUnavailable("未配置 LLM API Key，无法调用模型")

        payload = {
            "model": model or self.settings.model,
            "temperature": self.settings.temperature if temperature is None else temperature,
            "max_tokens": self.settings.max_tokens if max_tokens is None else max_tokens,
            "messages": messages,
        }
        last_error: LLMError | None = None
        for attempt in range(self.settings.retries + 1):
            try:
                return self._post(payload)
            except LLMHTTPError as exc:
                # 4xx 多为参数或鉴权问题，重试无意义（408/429 除外）
                if 400 <= exc.status < 500 and exc.status not in (408, 429):
                    raise
                last_error = exc
            except LLMError as exc:
                last_error = exc
            if attempt >= self.settings.retries:
                break
        raise last_error or LLMError("LLM 调用失败")

    def chat_json(
        self,
        messages: list[dict[str, str]],
        *,
        temperature: float | None = None,
        max_tokens: int | None = None,
        model: str | None = None,
    ) -> dict[str, Any]:
        content = self.chat(
            messages,
            temperature=temperature,
            max_tokens=max_tokens,
            model=model,
        )
        return extract_json(content)


__all__ = [
    "LLMSettings",
    "LLMClient",
    "LLMError",
    "LLMHTTPError",
    "LLMUnavailable",
    "extract_json",
]
