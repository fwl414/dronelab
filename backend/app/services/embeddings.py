"""可插拔 embedding 客户端（OpenAI 兼容 /embeddings）。

约定：
- 配置读取 `DFSILS_EMBEDDING_*`，未配置 API Key 时 `enabled=False`，
  检索自动回退到本地特征哈希向量，绝不伪造向量结果；
- 网络错误与 5xx 按 `retries` 重试，4xx（408/429 除外）直接失败；
- 返回向量统一 L2 归一化，检索侧直接点积即余弦相似度。
"""

from __future__ import annotations

import json
import math
import os
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

# 与 app.core.llm 一致：显式载入 backend/.env，保证后端能读到 embedding key
load_dotenv(Path(__file__).resolve().parents[2] / ".env", override=False)

# 单次请求的最大文本条数，避免超出服务端的 batch 限制
EMBED_BATCH_SIZE = 32


class EmbeddingUnavailable(RuntimeError):
    """未配置 API Key，或服务明确不可用。"""


class EmbeddingError(RuntimeError):
    """调用失败（网络、响应结构或维度不一致）。"""


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, "").strip() or default


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    try:
        return float(raw) if raw else default
    except (TypeError, ValueError):
        return default


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    try:
        return int(raw) if raw else default
    except (TypeError, ValueError):
        return default


@dataclass(frozen=True)
class EmbeddingSettings:
    api_key: str = field(default_factory=lambda: _env("DFSILS_EMBEDDING_API_KEY"))
    base_url: str = field(
        default_factory=lambda: _env(
            "DFSILS_EMBEDDING_BASE_URL", "https://api.openai.com/v1"
        )
    )
    model: str = field(
        default_factory=lambda: _env(
            "DFSILS_EMBEDDING_MODEL", "text-embedding-3-small"
        )
    )
    timeout: float = field(
        default_factory=lambda: _env_float("DFSILS_EMBEDDING_TIMEOUT", 30.0)
    )
    retries: int = field(
        default_factory=lambda: _env_int("DFSILS_EMBEDDING_RETRIES", 1)
    )

    @property
    def enabled(self) -> bool:
        return bool(self.api_key)


def _normalize(vector: list[float]) -> tuple[float, ...]:
    norm = math.sqrt(sum(value * value for value in vector))
    if norm == 0:
        return tuple(vector)
    return tuple(value / norm for value in vector)


class EmbeddingClient:
    """最小 embedding 客户端；只提供 `embed(texts)` 一个入口。"""

    def __init__(self, settings: EmbeddingSettings | None = None) -> None:
        self.settings = settings or EmbeddingSettings()

    @property
    def enabled(self) -> bool:
        return self.settings.enabled

    @property
    def model(self) -> str:
        return self.settings.model

    def _post(self, texts: list[str]) -> list[list[float]]:
        payload = {"model": self.settings.model, "input": texts}
        request = urllib.request.Request(
            f"{self.settings.base_url.rstrip('/')}/embeddings",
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
            raise EmbeddingError(f"Embedding HTTP {exc.code}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise EmbeddingError(f"Embedding 网络错误: {exc}") from exc

        data = body.get("data") if isinstance(body, dict) else None
        if not isinstance(data, list) or len(data) != len(texts):
            raise EmbeddingError("Embedding 响应条数与请求不一致")
        vectors: list[list[float]] = []
        for index, item in enumerate(data):
            vector = item.get("embedding") if isinstance(item, dict) else None
            if not isinstance(vector, list) or not vector:
                raise EmbeddingError(f"Embedding 第 {index} 条缺少 embedding")
            try:
                vectors.append([float(value) for value in vector])
            except (TypeError, ValueError) as exc:
                raise EmbeddingError(f"Embedding 第 {index} 条含非数值") from exc
        return vectors

    def embed(self, texts: list[str]) -> list[tuple[float, ...]]:
        """按批请求并按 L2 归一化返回；未启用 key 时抛 EmbeddingUnavailable。"""
        if not self.enabled:
            raise EmbeddingUnavailable("未配置 Embedding API Key")
        if not texts:
            return []
        vectors: list[tuple[float, ...]] = []
        for start in range(0, len(texts), EMBED_BATCH_SIZE):
            batch = texts[start : start + EMBED_BATCH_SIZE]
            last_error: EmbeddingError | None = None
            for attempt in range(self.settings.retries + 1):
                try:
                    raw = self._post(batch)
                    vectors.extend(_normalize(vector) for vector in raw)
                    break
                except EmbeddingError as exc:
                    last_error = exc
                    if attempt >= self.settings.retries:
                        raise
            if last_error is not None and len(vectors) < start + len(batch):
                raise last_error
        return vectors


__all__ = [
    "EmbeddingClient",
    "EmbeddingError",
    "EmbeddingSettings",
    "EmbeddingUnavailable",
]
