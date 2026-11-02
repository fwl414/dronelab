"""HTML → Markdown（设计文档 2.5 解析规则）。

不引入第三方依赖：用标准库 HTMLParser 保留标题层级、列表、代码块与表格，
只取 `<article>` / `<main>` 正文，过滤 nav / footer / aside / script / style。
"""

from __future__ import annotations

import html as html_lib
import re
from dataclasses import dataclass
from html.parser import HTMLParser

SKIP_TAGS = {
    "script",
    "style",
    "nav",
    "footer",
    "aside",
    "header",
    "noscript",
    "form",
    "svg",
    "iframe",
    "button",
    "template",
    "select",
    "option",
    "input",
    "label",
}

BLOCK_TAGS = {
    "p",
    "div",
    "section",
    "article",
    "main",
    "blockquote",
    "ul",
    "ol",
    "dl",
    "dt",
    "dd",
    "figure",
    "figcaption",
    "hr",
}

HEADING_TAGS = {"h1": 1, "h2": 2, "h3": 3, "h4": 4, "h5": 5, "h6": 6}


def _squash(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


class _HtmlToMarkdown(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.skip_stack: list[str] = []
        self.depth = {"article": 0, "main": 0}
        self.events: dict[str, list[tuple]] = {"article": [], "main": [], "body": []}
        self.in_title = False
        self.title_parts: list[str] = []
        self.heading_level = 0
        self.heading_parts: list[str] = []
        self.in_pre = False
        self.pre_parts: list[str] = []
        self.in_li = False
        self.li_parts: list[str] = []
        self.in_table = False
        self.table_rows: list[list[str]] = []
        self.current_row: list[str] = []
        self.cell_parts: list[str] | None = None
        self.quote_depth = 0
        self.pending: list[str] = []
        self.updated_at: str | None = None

    # ---------- 事件收集 ----------
    def _emit(self, kind: str, payload) -> None:
        for name, events in self.events.items():
            if name == "body" or self.depth.get(name, 0) > 0:
                events.append((kind, payload))

    def _flush(self) -> None:
        text = _squash("".join(self.pending))
        self.pending = []
        if not text:
            return
        if self.quote_depth:
            self._emit("quote", text)
        else:
            self._emit("para", text)

    # ---------- HTMLParser 回调 ----------
    def handle_starttag(self, tag: str, attrs) -> None:
        tag = tag.lower()
        if tag in SKIP_TAGS:
            self.skip_stack.append(tag)
            return
        if self.skip_stack:
            return

        attrs_map = {name.lower(): (value or "") for name, value in attrs}
        if tag == "title":
            self.in_title = True
            return
        if tag == "meta":
            prop = (attrs_map.get("property") or attrs_map.get("name") or "").lower()
            if prop in {"article:modified_time", "og:updated_time", "last-modified"}:
                value = attrs_map.get("content", "").strip()
                if value and not self.updated_at:
                    self.updated_at = value
            return
        if tag == "article":
            self.depth["article"] += 1
        elif tag == "main":
            self.depth["main"] += 1

        if tag in HEADING_TAGS:
            self._flush()
            self.heading_level = HEADING_TAGS[tag]
            self.heading_parts = []
            return
        if tag == "pre":
            self._flush()
            self.in_pre = True
            self.pre_parts = []
            return
        if tag == "li":
            self._flush()
            self.in_li = True
            self.li_parts = []
            return
        if tag == "table":
            self._flush()
            self.in_table = True
            self.table_rows = []
            self.current_row = []
            return
        if self.in_table:
            if tag == "tr":
                self.current_row = []
            elif tag in {"td", "th"}:
                self.cell_parts = []
            return
        if tag in BLOCK_TAGS:
            self._flush()
            if tag == "blockquote":
                self.quote_depth += 1
            return
        if tag in {"br", "hr"}:
            self._flush()

    def handle_startendtag(self, tag: str, attrs) -> None:
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if self.skip_stack:
            if tag == self.skip_stack[-1]:
                self.skip_stack.pop()
            return

        if tag == "title":
            self.in_title = False
            return
        if tag in HEADING_TAGS and self.heading_level:
            text = _squash("".join(self.heading_parts))
            self.heading_level = 0
            self.heading_parts = []
            if text:
                self._emit("heading", (HEADING_TAGS[tag], text))
            return
        if tag == "pre" and self.in_pre:
            text = "".join(self.pre_parts).strip("\n")
            self.in_pre = False
            self.pre_parts = []
            if text.strip():
                self._emit("code", text)
            return
        if tag == "li" and self.in_li:
            text = _squash("".join(self.li_parts))
            self.in_li = False
            self.li_parts = []
            if text:
                self._emit("li", text)
            return
        if self.in_table:
            if tag in {"td", "th"} and self.cell_parts is not None:
                self.current_row.append(_squash("".join(self.cell_parts)))
                self.cell_parts = None
            elif tag == "tr":
                if any(cell for cell in self.current_row):
                    self.table_rows.append(self.current_row)
                self.current_row = []
            elif tag == "table":
                self.in_table = False
                if self.table_rows:
                    self._emit("table", self.table_rows)
                self.table_rows = []
            return

        if tag == "article":
            self.depth["article"] = max(0, self.depth["article"] - 1)
        elif tag == "main":
            self.depth["main"] = max(0, self.depth["main"] - 1)
        if tag in BLOCK_TAGS:
            self._flush()
            if tag == "blockquote":
                self.quote_depth = max(0, self.quote_depth - 1)

    def handle_data(self, data: str) -> None:
        if self.skip_stack:
            return
        if self.in_title:
            self.title_parts.append(data)
            return
        if self.in_pre:
            self.pre_parts.append(data)
            return
        if self.cell_parts is not None:
            self.cell_parts.append(data)
            return
        if self.heading_level:
            self.heading_parts.append(data)
            return
        if self.in_li:
            self.li_parts.append(data)
            return
        self.pending.append(data)

    # ---------- 收尾 ----------
    def close(self) -> None:
        super().close()
        if not self.in_pre:
            self._flush()

    def _chosen_events(self) -> list[tuple]:
        for name in ("article", "main"):
            events = self.events[name]
            chars = _events_chars(events)
            if chars >= 120:
                return events
        return self.events["body"]

    def title(self) -> str:
        raw = _squash("".join(self.title_parts))
        raw = html_lib.unescape(raw)
        return re.split(r"\s+[|–-]\s+", raw)[0].strip()

    def markdown(self) -> str:
        return _render(self._chosen_events())

    def plain_text(self) -> str:
        return _events_text(self._chosen_events())


def _events_chars(events: list[tuple]) -> int:
    total = 0
    for kind, payload in events:
        if kind in {"para", "li", "quote"}:
            total += len(payload)
        elif kind == "heading":
            total += len(payload[1])
        elif kind == "table":
            total += sum(len(cell) for row in payload for cell in row)
        elif kind == "code":
            total += len(payload)
    return total


def _events_text(events: list[tuple]) -> str:
    parts: list[str] = []
    for kind, payload in events:
        if kind == "heading":
            parts.append(payload[1])
        elif kind == "table":
            parts.extend(cell for row in payload for cell in row)
        else:
            parts.append(payload)
    return "\n".join(parts)


def _table_markdown(rows: list[list[str]]) -> list[str]:
    if not rows:
        return []
    width = max(len(row) for row in rows)
    normalized = [row + [""] * (width - len(row)) for row in rows]
    if width < 2:
        return [normalized[0][0], ""]
    header = normalized[0]
    lines = ["| " + " | ".join(header) + " |", "| " + " | ".join(["---"] * width) + " |"]
    for row in normalized[1:]:
        lines.append("| " + " | ".join(row) + " |")
    return lines + [""]


def _render(events: list[tuple]) -> str:
    lines: list[str] = []
    buffer: list[str] = []

    def flush_list() -> None:
        if not buffer:
            return
        if lines and lines[-1] != "":
            lines.append("")
        lines.extend(buffer)
        lines.append("")
        buffer.clear()

    for kind, payload in events:
        if kind == "heading":
            flush_list()
            level, text = payload
            if lines and lines[-1] != "":
                lines.append("")
            lines.extend(["#" * min(level, 4) + " " + text, ""])
        elif kind == "para":
            flush_list()
            if lines and lines[-1] != "":
                lines.append("")
            lines.extend([payload, ""])
        elif kind == "li":
            buffer.append(f"- {payload}")
        elif kind == "quote":
            flush_list()
            lines.extend([f"> {payload}", ""])
        elif kind == "code":
            flush_list()
            lines.extend(["```", payload, "```", ""])
        elif kind == "table":
            flush_list()
            lines.extend(_table_markdown(payload))
    flush_list()

    markdown = "\n".join(lines)
    markdown = re.sub(r"\n{3,}", "\n\n", markdown)
    return markdown.strip()


@dataclass
class ParsedPage:
    title: str
    markdown: str
    updated_at: str | None
    plain_text: str


def parse_html(html: str) -> ParsedPage:
    parser = _HtmlToMarkdown()
    parser.feed(html)
    parser.close()
    return ParsedPage(
        title=parser.title(),
        markdown=parser.markdown(),
        updated_at=parser.updated_at,
        plain_text=parser.plain_text(),
    )


def extract_plain_text(html: str) -> str:
    """抓取阶段的轻量正文：用于计算页面级 content_hash。"""
    return parse_html(html).plain_text
