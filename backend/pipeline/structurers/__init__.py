from __future__ import annotations

from pipeline.config import LLMSettings
from pipeline.structurers.base import StructuringFailed, Structurizer
from pipeline.structurers.llm import LLMStructurizer
from pipeline.structurers.rule_based import RuleBasedStructurizer


def build_structurizer(mode: str = "auto", settings: LLMSettings | None = None) -> Structurizer:
    """auto: 有 key 用 LLM，否则规则降级；llm 模式缺 key 直接报错，不静默降级。"""
    settings = settings or LLMSettings()
    if mode == "rule":
        return RuleBasedStructurizer()
    if mode == "llm":
        return LLMStructurizer(settings)
    if mode == "auto":
        if settings.enabled:
            return LLMStructurizer(settings)
        return RuleBasedStructurizer()
    raise ValueError(f"未知结构化模式 {mode}，可选 auto / rule / llm")


__all__ = [
    "Structurizer",
    "StructuringFailed",
    "RuleBasedStructurizer",
    "LLMStructurizer",
    "build_structurizer",
]
