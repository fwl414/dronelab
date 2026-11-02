"""LLM 结构化适配层（复用 app.core.llm 的统一客户端）。

未配置 LLM API Key 时由 build_structurizer 自动降级为规则实现，
这里不会伪造任何模型输出；调用失败重试后仍不通过 Schema 的块进入 failed_structuring。
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from app.core.llm import LLMClient, LLMError, LLMSettings, LLMUnavailable
from pipeline.config import CACHE_DIR
from pipeline.models import Chunk, StructuredNode
from pipeline.structurers.base import StructuringFailed

PROMPT_VERSION = "v1"
# 设计文档 2.6：Schema 校验失败重试 2 次；网络重试由 LLMClient 内部处理
SCHEMA_RETRIES = 2

SYSTEM_PROMPT = """你是一名无人机领域的技术编辑，负责把官方文档改写为面向零基础学习者的知识点。
要求：
1. 只输出 JSON，不要输出任何解释性文字或代码块围栏。
2. 所有内容必须能由给定原文支撑，禁止编造型号、参数、结论。
3. summary 用一句话说清“它是什么、干什么用”。
4. contentMarkdown 使用比喻解释，避免堆砌术语；首次出现的术语要解释，300–600 字。
5. 生成 3 道单选题：1 道概念题、1 道作用题、1 道易错题，每题 4 个选项且仅 1 个正确。
6. 生成 1 道面试简答题，并给出 4–6 个评分关键词。
7. 若原文信息不足以支撑某字段，该字段填 null，不要猜测。

输出字段：
title, category(HARDWARE|PROTOCOL|CODE), difficulty(1-3), summary,
contentMarkdown, keywords[], quizzes[{stem, options[4], answerIndex, explanation}],
interviewQuestion{question, rubricKeywords[], referenceAnswer}, sourceUrl, sourceAnchor
"""


def _sha1(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


class LLMStructurizer:
    name = "llm"
    degraded = False
    note = ""

    def __init__(self, settings: LLMSettings | None = None, cache_dir: Path | None = None) -> None:
        self.settings = settings or LLMSettings()
        if not self.settings.enabled:
            raise ValueError("未配置 LLM API Key（DFSILS_LLM_API_KEY / PIPELINE_LLM_API_KEY）")
        self.client = LLMClient(self.settings)
        self.cache_dir = (cache_dir or CACHE_DIR) / "struct"
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _cache_path(self, chunk: Chunk) -> Path:
        key = _sha1(f"{chunk.markdown}|{PROMPT_VERSION}|{self.settings.model}")
        return self.cache_dir / f"{key}.json"

    def _call(self, chunk: Chunk) -> dict:
        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": (
                    f"页面标题：{chunk.doc_title}\n"
                    f"小节标题：{chunk.section_title}\n"
                    f"来源：{chunk.doc_url}#{chunk.anchor}\n\n"
                    f"原文：\n{chunk.markdown}"
                ),
            },
        ]
        try:
            return self.client.chat_json(messages)
        except (LLMUnavailable, LLMError) as exc:
            raise StructuringFailed(f"LLM 调用失败: {exc}") from exc

    def structurize(self, chunk: Chunk) -> StructuredNode:
        cache_path = self._cache_path(chunk)
        if cache_path.exists():
            try:
                return StructuredNode.model_validate(
                    json.loads(cache_path.read_text(encoding="utf-8"))
                )
            except (ValueError, json.JSONDecodeError):
                cache_path.unlink(missing_ok=True)

        last_error: Exception | None = None
        for _ in range(SCHEMA_RETRIES + 1):
            try:
                data = self._call(chunk)
                data.setdefault("sourceUrl", chunk.doc_url)
                data.setdefault("sourceAnchor", f"#{chunk.anchor}" if chunk.anchor else None)
                node = StructuredNode.model_validate(data)
            except (StructuringFailed, ValueError) as exc:
                last_error = exc
                continue
            cache_path.write_text(
                json.dumps(node.model_dump(by_alias=True), ensure_ascii=False, indent=2),
                encoding="utf-8",
            )
            return node
        raise StructuringFailed(str(last_error))
