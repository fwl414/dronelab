"""结构化器接口：LLM 与规则降级实现遵循同一契约。"""

from __future__ import annotations

from typing import Protocol

from pipeline.models import Chunk, StructuredNode


class StructuringFailed(RuntimeError):
    pass


class Structurizer(Protocol):
    name: str
    degraded: bool

    def structurize(self, chunk: Chunk) -> StructuredNode: ...
