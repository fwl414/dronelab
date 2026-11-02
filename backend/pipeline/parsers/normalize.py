"""Normalize：清洗空白、术语归一、按 H2/H3 切块（设计文档 2.5）。"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field

from pipeline.config import CHUNK_MAX_TOKENS, CHUNK_MIN_TOKENS, CHUNK_OVERLAP_TOKENS
from pipeline.models import Chunk, ParsedDoc

# 固定写法，避免同义词导致检索失败（2.5 解析规则第 3 条）
TERM_FIXES: tuple[tuple[str, str], ...] = (
    (r"\bmavlink\s*2\b", "MAVLink 2"),
    (r"\bmavlink\b", "MAVLink"),
    (r"\bpx4\b", "PX4"),
    (r"\bardupilot\b", "ArduPilot"),
    (r"\bros\s*2\b", "ROS2"),
    (r"\bros2\b", "ROS2"),
    (r"\bq\s*ground\s*control\b", "QGroundControl"),
    (r"\bqgroundcontrol\b", "QGroundControl"),
    (r"\buxrce\s*[-–]\s*dds\b", "uXRCE-DDS"),
    (r"\bekf\s*2\b", "EKF2"),
    (r"\bekf2\b", "EKF2"),
    (r"\besc(s)?\b", lambda m: "ESC" + (m.group(1) or "")),
    (r"\bpwm\b", "PWM"),
    (r"\bgps\b", "GPS"),
    (r"\bimu\b", "IMU"),
    (r"\buart\b", "UART"),
    (r"\bi2c\b", "I2C"),
    (r"\bspi\b", "SPI"),
    (r"\bsbus\b", "SBUS"),
    (r"\bcrsf\b", "CRSF"),
    (r"\bdshot\b", "DShot"),
    (r"\bdronecan\b", "DroneCAN"),
    (r"\btelem\b", "TELEM"),
    (r"\brtk\b", "RTK"),
    (r"\bfmu\b", "FMU"),
)

_ZERO_WIDTH = re.compile("[\u200b\u200c\u200d\ufeff]")
_MULTI_BLANK = re.compile(r"\n{3,}")
_TRAILING_SPACE = re.compile(r"[ \t]+$", re.MULTILINE)


def fix_terms(text: str) -> str:
    for pattern, replacement in TERM_FIXES:
        if callable(replacement):
            text = re.sub(pattern, replacement, text, flags=re.IGNORECASE)
        else:
            text = re.sub(pattern, replacement, text, flags=re.IGNORECASE)
    return text


def clean_markdown(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _ZERO_WIDTH.sub("", text)
    lines: list[str] = []
    in_code = False
    for raw in text.split("\n"):
        if raw.strip().startswith("```"):
            in_code = not in_code
            lines.append(raw.rstrip())
            continue
        if in_code:
            lines.append(raw.rstrip())
        else:
            lines.append(re.sub(r"[ \t]{2,}", " ", raw).rstrip())
    cleaned = "\n".join(lines)
    cleaned = _TRAILING_SPACE.sub("", cleaned)
    cleaned = _MULTI_BLANK.sub("\n\n", cleaned)
    return fix_terms(cleaned).strip()


def slugify(title: str, fallback: str = "section") -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return slug or fallback


def estimate_tokens(text: str) -> int:
    cjk = len(re.findall(r"[\u4e00-\u9fff]", text))
    words = len(re.findall(r"[A-Za-z0-9_]+", text))
    return max(1, int(cjk + words * 1.3))


def sha1(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


@dataclass
class Section:
    title: str
    level: int
    body: str = ""
    anchor: str = ""


@dataclass
class _Group:
    sections: list[Section] = field(default_factory=list)

    @property
    def title(self) -> str:
        return self.sections[0].title

    @property
    def level(self) -> int:
        return self.sections[0].level

    @property
    def anchor(self) -> str:
        return self.sections[0].anchor

    @property
    def body(self) -> str:
        parts: list[str] = []
        for section in self.sections:
            heading = "#" * min(max(section.level, 2), 4)
            if section.title and section.title.lower() != self.title.lower():
                parts.append(f"{heading} {section.title}")
            parts.append(section.body)
        return "\n\n".join(part for part in parts if part.strip())

    @property
    def tokens(self) -> int:
        return estimate_tokens(self.body)


def _strip_heading_marks(text: str) -> str:
    return re.sub(r"[#*`>]+", "", text).strip()


def split_sections(markdown: str, doc_title: str) -> list[Section]:
    """按 H1/H2/H3 切分；H1 视为文档标题，不单独成节。"""
    sections: list[Section] = []
    current = Section(title=doc_title.strip() or "Overview", level=1, anchor=slugify(doc_title))
    buffer: list[str] = []
    in_code = False
    counter = 0

    def push() -> None:
        nonlocal counter
        body = "\n".join(buffer).strip()
        current.body = body
        if not current.anchor:
            counter += 1
            current.anchor = slugify(current.title, fallback=f"section-{counter}")
        if body:
            sections.append(current)

    for line in markdown.split("\n"):
        if line.strip().startswith("```"):
            in_code = not in_code
            buffer.append(line)
            continue
        match = None if in_code else re.match(r"^(#{1,3})\s+(.+?)\s*$", line)
        if match:
            title = _strip_heading_marks(match.group(2))
            level = len(match.group(1))
            if level == 1 and not "\n".join(buffer).strip():
                current.title = title
                current.anchor = slugify(title)
                continue
            push()
            current = Section(title=title, level=level, anchor=slugify(title))
            buffer = []
            continue
        buffer.append(line)
    push()
    return sections


def _paragraphs(text: str) -> list[str]:
    blocks: list[str] = []
    buffer: list[str] = []
    in_code = False
    for line in text.split("\n"):
        if line.strip().startswith("```"):
            in_code = not in_code
            buffer.append(line)
            continue
        if not in_code and not line.strip():
            if buffer:
                blocks.append("\n".join(buffer).strip())
                buffer = []
            continue
        buffer.append(line)
    if buffer:
        blocks.append("\n".join(buffer).strip())
    return [block for block in blocks if block]


def _split_long(body: str, max_tokens: int, overlap: int) -> list[str]:
    paragraphs = _paragraphs(body)
    if len(paragraphs) <= 1:
        return [body]
    parts: list[str] = []
    current: list[str] = []
    current_tokens = 0
    for paragraph in paragraphs:
        tokens = estimate_tokens(paragraph)
        if current and current_tokens + tokens > max_tokens:
            parts.append("\n\n".join(current))
            carry: list[str] = []
            carry_tokens = 0
            for previous in reversed(current):
                previous_tokens = estimate_tokens(previous)
                if carry_tokens + previous_tokens > overlap:
                    break
                carry.insert(0, previous)
                carry_tokens += previous_tokens
            current = carry
            current_tokens = carry_tokens
        current.append(paragraph)
        current_tokens += tokens
    if current:
        parts.append("\n\n".join(current))
    return parts


def chunk_document(
    doc: ParsedDoc,
    min_tokens: int = CHUNK_MIN_TOKENS,
    max_tokens: int = CHUNK_MAX_TOKENS,
    overlap: int = CHUNK_OVERLAP_TOKENS,
) -> list[Chunk]:
    markdown = clean_markdown(doc.markdown)
    sections = split_sections(markdown, doc.title)
    groups: list[_Group] = []
    index = 0
    while index < len(sections):
        group = _Group([sections[index]])
        index += 1
        while index < len(sections):
            candidate = sections[index]
            merged_tokens = estimate_tokens(group.body + "\n\n" + candidate.body)
            # 目标 800–1500 tokens：过短的小节（常见于 H2/H3 并列小节）向后合并，
            # 但不跨越上限，避免 embedding 片段过长
            if group.tokens < min_tokens and merged_tokens <= max_tokens:
                group.sections.append(candidate)
                index += 1
                continue
            break
        groups.append(group)

    chunks: list[Chunk] = []
    order = 0
    for group in groups:
        heading = "#" * min(max(group.level, 2), 4)
        base_markdown = group.body
        if group.title.lower() != doc.title.strip().lower():
            base_markdown = f"{heading} {group.title}\n\n{base_markdown}"
        parts = (
            _split_long(base_markdown, max_tokens, overlap)
            if estimate_tokens(base_markdown) > max_tokens
            else [base_markdown]
        )
        for part in parts:
            part = clean_markdown(part)
            # 跳过目录式/过短残片，减少噪声节点
            if len(part) < 60:
                continue
            content_hash = sha1(part)
            order += 1
            chunk_id = "ch_" + sha1(f"{doc.url}|{group.anchor}|{content_hash}")[:16]
            chunks.append(
                Chunk(
                    id=chunk_id,
                    doc_url=doc.url,
                    source=doc.source,
                    doc_title=doc.title,
                    section_title=group.title,
                    anchor=group.anchor,
                    markdown=part,
                    token_estimate=estimate_tokens(part),
                    content_hash=content_hash,
                    order=order,
                )
            )
    return chunks
