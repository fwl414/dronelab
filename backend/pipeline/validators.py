"""Validate：Schema 校验 + 去重 + 质量规则（设计文档 2.6 质量规则）。"""

from __future__ import annotations

import re

from pipeline.models import StructuredRecord, ValidatedCandidate
from pipeline.parsers.normalize import clean_markdown, sha1

MIN_CONTENT_CHARS = 150
MAX_CONTENT_CHARS = 1200
MAX_SUMMARY_CHARS = 160


def node_key_for(title: str, category: str) -> str:
    """知识点唯一键：sha1(title + category)（文档 2.4 去重指纹）。"""
    return sha1(f"{title.strip()}{category.strip()}")


def _grounded(stem: str, content: str) -> bool:
    lowered = content.lower()
    tokens = [token for token in re.findall(r"[A-Za-z][A-Za-z0-9_]{3,}", stem) if token]
    return any(token.lower() in lowered for token in tokens)


def validate_record(
    record: StructuredRecord,
    existing_keys: dict[str, str] | None = None,
    existing_hashes: dict[str, str] | None = None,
    seen_keys: dict[str, str] | None = None,
) -> ValidatedCandidate:
    node = record.node
    existing_keys = existing_keys or {}
    existing_hashes = existing_hashes or {}
    seen_keys = seen_keys or {}

    errors: list[str] = []
    warnings: list[str] = []

    title = node.title.strip()
    if len(title) < 2:
        errors.append("title_missing")
    elif len(title) > 60:
        warnings.append("title_too_long")

    if not 1 <= node.difficulty <= 3:
        errors.append("difficulty_out_of_range")

    if not node.source_url:
        errors.append("source_url_missing")

    summary = node.summary.strip()
    if len(summary) < 8:
        warnings.append("summary_missing")
    elif len(summary) > MAX_SUMMARY_CHARS:
        warnings.append("summary_too_long")

    content = clean_markdown(node.content_markdown)
    if len(content) < MIN_CONTENT_CHARS:
        warnings.append("content_too_short")
    elif len(content) > MAX_CONTENT_CHARS:
        warnings.append("content_too_long")

    if len(node.quizzes) != 3:
        warnings.append("quizzes_needed_3")
    seen_stems: set[str] = set()
    for quiz in node.quizzes:
        stem = quiz.stem.strip()
        if stem in seen_stems:
            warnings.append("quiz_duplicate_stem")
        seen_stems.add(stem)
        options = [option.strip() for option in quiz.options]
        if len(options) != 4 or not all(options):
            errors.append("quiz_options_not_4")
        elif len(set(options)) != 4:
            errors.append("quiz_options_duplicate")
        if not 0 <= quiz.answer_index <= 3 or quiz.answer_index >= len(options):
            errors.append("quiz_answer_index_out_of_range")
        if not quiz.explanation:
            warnings.append("quiz_explanation_missing")
        if stem and not _grounded(stem, content):
            warnings.append("quiz_not_grounded")

    interview = node.interview_question
    if interview is None:
        warnings.append("interview_missing")
    else:
        if not interview.question.strip():
            warnings.append("interview_question_empty")
        keyword_count = len([word for word in interview.rubric_keywords if word.strip()])
        if keyword_count < 4 or keyword_count > 6:
            warnings.append("rubric_keywords_out_of_range")

    if record.degraded:
        warnings.append("degraded_rule_structuring")

    node_key = node_key_for(title, node.category)
    content_hash = sha1(content)

    status: str = "NEEDS_REVIEW" if warnings else "READY"
    duplicate_of: str | None = None

    if content_hash in existing_hashes:
        status = "DUPLICATE"
        duplicate_of = existing_hashes[content_hash]
    elif node_key in seen_keys and seen_keys[node_key] == content_hash:
        status = "DUPLICATE"
        duplicate_of = node_key
    elif node_key in seen_keys or node_key in existing_keys:
        if existing_keys.get(node_key) == content_hash or seen_keys.get(node_key) == content_hash:
            status = "DUPLICATE"
            duplicate_of = node_key
        else:
            warnings.append("merge_candidate")
            status = "NEEDS_REVIEW"

    if errors:
        status = "INVALID"

    return ValidatedCandidate(
        chunk_id=record.chunk.id,
        doc_title=record.chunk.doc_title,
        section_title=record.chunk.section_title,
        title=title,
        category=node.category,
        difficulty=node.difficulty,
        summary=summary,
        content_markdown=content,
        node_key=node_key,
        content_hash=content_hash,
        source_url=node.source_url,
        source_anchor=node.source_anchor,
        status=status,  # type: ignore[arg-type]
        warnings=sorted(set(warnings)),
        errors=sorted(set(errors)),
        duplicate_of=duplicate_of,
        degraded=record.degraded,
        structurizer=record.structurizer,
        note=record.note,
        node=node,
    )
