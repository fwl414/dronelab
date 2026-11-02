"""规则结构化（无 LLM 时的降级路径）。

只做「可被原文支撑」的抽取：标题/摘要/关键词来自原文，选择题由原句挖空生成，
避免编造型号与参数。产物会带 degraded 标记，审核时人工确认后才允许发布。
"""

from __future__ import annotations

import hashlib
import re
from collections import Counter

from pipeline.models import Chunk, StructuredInterview, StructuredNode, StructuredQuiz
from pipeline.parsers.normalize import estimate_tokens
from pipeline.structurers.base import Structurizer

GLOSSARY: tuple[str, ...] = (
    "MAVLink",
    "PX4",
    "ArduPilot",
    "ROS2",
    "QGroundControl",
    "uXRCE-DDS",
    "EKF2",
    "ESC",
    "PWM",
    "IMU",
    "GPS",
    "UART",
    "I2C",
    "SPI",
    "CAN",
    "SBUS",
    "CRSF",
    "DShot",
    "DroneCAN",
    "TELEM",
    "RTK",
    "FMU",
    "motor",
    "propeller",
    "battery",
    "servo",
    "flight controller",
    "Pixhawk",
    "power module",
    "barometer",
    "magnetometer",
    "accelerometer",
    "gyroscope",
    "compass",
    "telemetry",
    "firmware",
    "parameter",
    "estimator",
    "offboard",
    "waypoint",
    "mission",
    "arming",
    "failsafe",
    "calibration",
    "sensor",
    "topic",
    "node",
)

CATEGORY_HINTS: dict[str, tuple[str, ...]] = {
    "HARDWARE": (
        "motor",
        "ESC",
        "propeller",
        "battery",
        "servo",
        "flight controller",
        "Pixhawk",
        "power module",
        "IMU",
        "GPS",
        "barometer",
        "magnetometer",
        "accelerometer",
        "gyroscope",
        "compass",
        "sensor",
        "FMU",
    ),
    "PROTOCOL": (
        "MAVLink",
        "UART",
        "telemetry",
        "SBUS",
        "CRSF",
        "CAN",
        "I2C",
        "SPI",
        "DShot",
        "DroneCAN",
        "TELEM",
        "QGroundControl",
        "uXRCE-DDS",
        "RTK",
    ),
    "CODE": (
        "PX4",
        "ArduPilot",
        "ROS2",
        "parameter",
        "firmware",
        "estimator",
        "EKF2",
        "offboard",
        "waypoint",
        "mission",
        "arming",
        "failsafe",
        "calibration",
        "topic",
        "node",
    ),
}

_SENTENCE_SPLIT = re.compile(r"(?<=[.!?。！？])\s+|\n{2,}")
_TERM_CACHE: dict[str, re.Pattern[str]] = {}


def _term_pattern(term: str) -> re.Pattern[str]:
    if term not in _TERM_CACHE:
        _TERM_CACHE[term] = re.compile(
            rf"(?<![A-Za-z0-9_]){re.escape(term)}(?![A-Za-z0-9_])", re.IGNORECASE
        )
    return _TERM_CACHE[term]


def find_terms(text: str) -> Counter:
    counts: Counter = Counter()
    for term in GLOSSARY:
        matches = _term_pattern(term).findall(text)
        if matches:
            counts[term] += len(matches)
    return counts


def _sentences(markdown: str) -> list[str]:
    sentences: list[str] = []
    in_code = False
    for line in markdown.split("\n"):
        if line.strip().startswith("```"):
            in_code = not in_code
            continue
        if in_code:
            continue
        stripped = line.strip()
        if not stripped or stripped.startswith(("#", "|", ">", "- ", "* ")):
            continue
        for sentence in _SENTENCE_SPLIT.split(stripped):
            sentence = re.sub(r"\s+", " ", sentence).strip()
            if not 30 <= len(sentence) <= 360:
                continue
            if sentence.rstrip().endswith(":") or "http" in sentence.lower():
                continue
            if any(hint in sentence.lower() for hint in ("see:", "refer to", "click ")):
                continue
            sentences.append(sentence)
    return sentences


def _pick_category(counts: Counter) -> str:
    scores: dict[str, int] = {}
    lowered = {term.lower(): count for term, count in counts.items()}
    for category, terms in CATEGORY_HINTS.items():
        scores[category] = sum(lowered.get(term.lower(), 0) for term in terms)
    best = max(scores.values()) if scores else 0
    if best == 0:
        return "CODE"
    for category in ("HARDWARE", "PROTOCOL", "CODE"):
        if scores[category] == best:
            return category
    return "CODE"


def _difficulty(tokens: int) -> int:
    if tokens < 250:
        return 1
    if tokens < 700:
        return 2
    return 3


def _stable_sort_key(*parts: str) -> str:
    return hashlib.sha1("|".join(parts).encode("utf-8")).hexdigest()


def _build_quizzes(markdown: str, counts: Counter) -> list[StructuredQuiz]:
    sentences = _sentences(markdown)
    used_terms: set[str] = set()
    used_stems: set[str] = set()
    quizzes: list[StructuredQuiz] = []

    # 第一轮优先用不同术语；不足 3 题时允许同一术语换个句子再出题
    for allow_reuse in (False, True):
        for sentence in sentences:
            if len(quizzes) >= 3:
                break
            matched: list[tuple[int, str, re.Match[str]]] = []
            for term in counts:
                match = _term_pattern(term).search(sentence)
                if match:
                    matched.append((match.start(), term, match))
            if not matched:
                continue
            matched.sort()
            _, term, match = matched[0]
            if not allow_reuse and term in used_terms:
                continue

            present = {found.lower() for _, found, _ in matched}
            candidates = [
                option
                for option in GLOSSARY
                if option.lower() != term.lower() and option.lower() not in present
            ]
            distractors = sorted(
                candidates, key=lambda option: _stable_sort_key(sentence, option)
            )[:3]
            if len(distractors) < 3:
                continue

            stem = sentence[: match.start()] + "____" + sentence[match.end() :]
            stem = stem.strip()
            if len(stem) < 20 or stem in used_stems:
                continue
            options = [term, *distractors]
            options.sort(key=lambda option: _stable_sort_key(stem, option))
            quizzes.append(
                StructuredQuiz(
                    stem=stem,
                    options=options,
                    answer_index=options.index(term),
                    explanation=sentence,
                )
            )
            used_terms.add(term)
            used_stems.add(stem)
        if len(quizzes) >= 3:
            break
    return quizzes


_COMMON_WORDS = {
    "the",
    "this",
    "that",
    "these",
    "those",
    "note",
    "warning",
    "important",
    "tip",
    "info",
    "for",
    "and",
    "with",
    "when",
    "from",
    "into",
}


def _fallback_terms(markdown: str, exclude: set[str], limit: int) -> list[str]:
    """评分词兜底：从正文中挑出重复出现的技术型词（保持原文可支撑）。"""
    tokens = re.findall(r"\b[A-Z][A-Za-z0-9-]{3,}\b", markdown)
    counts = Counter(
        token for token in tokens if token.lower() not in exclude and token.lower() not in _COMMON_WORDS
    )
    return [token for token, _ in counts.most_common(limit)]


def _excerpt(markdown: str, limit: int = 1100) -> str:
    """生成不超过 limit 的正文摘录，优先在段落边界截断。"""
    paragraphs = [part.strip() for part in re.split(r"\n{2,}", markdown) if part.strip()]
    kept: list[str] = []
    total = 0
    for paragraph in paragraphs:
        extra = len(paragraph) + (2 if kept else 0)
        if kept and total + extra > limit:
            break
        if not kept and len(paragraph) > limit:
            cut = paragraph[:limit]
            window = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
            cut = cut[: window + 1] if window > limit * 0.5 else cut
            kept.append(cut.rstrip() + "…")
            total = len(kept[0])
            break
        kept.append(paragraph)
        total += extra
    text = "\n\n".join(kept).strip()
    if len(text) < limit and len(text) < len(markdown.strip()):
        text = text.rstrip() + "…"
    return text


def _build_interview(
    markdown: str, counts: Counter, category: str
) -> StructuredInterview | None:
    if not counts:
        return None
    category_terms = {term.lower() for term in CATEGORY_HINTS.get(category, ())}
    ranked = sorted(
        counts.items(),
        key=lambda item: (
            item[0].lower() in category_terms,
            item[1],
            -len(item[0]),
        ),
        reverse=True,
    )
    term = ranked[0][0]
    sentences = [s for s in _sentences(markdown) if _term_pattern(term).search(s)]
    sentences.sort(key=len)
    reference = sentences[0] if sentences else None
    rubric = [term]
    for other, _ in ranked[1:]:
        if len(rubric) >= 6:
            break
        if other.lower() not in {item.lower() for item in rubric}:
            rubric.append(other)
    if len(rubric) < 4:
        for candidate in _fallback_terms(
            markdown, {item.lower() for item in rubric}, 6 - len(rubric)
        ):
            rubric.append(candidate)
    return StructuredInterview(
        question=f"请解释「{term}」在无人机系统中的作用，并说明它会与哪些部件或流程配合。",
        rubric_keywords=rubric,
        reference_answer=reference,
        follow_up_seeds=[
            f"如果「{term}」配置错误，可能出现什么现象？",
            f"原文中提到「{term}」与哪些部件或流程存在依赖关系？",
        ],
    )


class RuleBasedStructurizer:
    """无 LLM 的确定性结构化，宁可少生成，也不编造。"""

    name = "rule"
    degraded = True
    note = "规则结构化（降级）：内容为原文摘录，需人工改写后再发布"

    def structurize(self, chunk: Chunk) -> StructuredNode:
        markdown = chunk.markdown
        counts = find_terms(markdown)
        category = _pick_category(counts)
        tokens = estimate_tokens(markdown)
        plain = re.sub(r"[#>*`|\-]+", " ", markdown)
        plain = re.sub(r"\s+", " ", plain).strip()
        summary_source = _sentences(markdown)
        summary = summary_source[0] if summary_source else plain[:100]
        if len(summary) > 96:
            summary = summary[:93].rstrip() + "…"

        keywords = [term for term, _ in counts.most_common(6)]
        quizzes = _build_quizzes(markdown, counts)
        interview = _build_interview(markdown, counts, category)

        return StructuredNode(
            title=(chunk.section_title or chunk.doc_title)[:60],
            category=category,
            difficulty=_difficulty(tokens),
            summary=summary,
            content_markdown=_excerpt(markdown, 1100),
            keywords=keywords,
            quizzes=quizzes,
            interview_question=interview,
            source_url=chunk.doc_url,
            source_anchor=f"#{chunk.anchor}" if chunk.anchor else None,
        )
