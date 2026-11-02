"""文档站采集器：种子页 + 同站链接发现，逐页落原始快照与指纹索引。"""

from __future__ import annotations

import hashlib
import re
from collections import deque
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urldefrag, urljoin, urlsplit

from pipeline.config import RAW_DIR, CrawlSettings
from pipeline.models import RawPageRecord
from pipeline.parsers.html_to_md import parse_html
from pipeline.sources import Source

STATIC_SUFFIXES = (
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".svg",
    ".webp",
    ".ico",
    ".css",
    ".js",
    ".pdf",
    ".zip",
    ".gz",
    ".mp4",
    ".webm",
    ".woff",
    ".woff2",
    ".ttf",
)

SKIP_PATH_HINTS = ("/search", "genindex", "/404", "/tags/", "/assets/", "/_static/")


class _LinkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag.lower() != "a":
            return
        for name, value in attrs:
            if name.lower() == "href" and value:
                self.links.append(value)


def _sha1(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def _url_key(url: str) -> str:
    clean, _ = urldefrag(url)
    return clean.rstrip("/") or clean


class DocSpider:
    def __init__(
        self,
        fetcher,
        source: Source,
        settings: CrawlSettings | None = None,
        raw_dir: Path | None = None,
    ) -> None:
        self.fetcher = fetcher
        self.source = source
        self.settings = settings or getattr(fetcher, "settings", CrawlSettings())
        self.raw_dir = raw_dir or RAW_DIR

    def _accept(self, url: str) -> bool:
        parts = urlsplit(url)
        if parts.scheme not in {"http", "https"}:
            return False
        if not parts.path.startswith(self.source.path_prefix):
            return False
        path = parts.path.lower()
        if path.endswith(STATIC_SUFFIXES):
            return False
        if any(hint in path for hint in SKIP_PATH_HINTS):
            return False
        return True

    def _discover(self, html: str, base_url: str) -> list[str]:
        parser = _LinkParser()
        try:
            parser.feed(html)
            parser.close()
        except Exception:  # 畸形 HTML 不应中断整轮抓取
            return []
        found: list[str] = []
        base_origin = urlsplit(base_url).netloc
        for href in parser.links:
            if href.startswith(("mailto:", "javascript:", "tel:", "#")):
                continue
            url, _ = urldefrag(urljoin(base_url, href))
            if urlsplit(url).netloc != base_origin:
                continue
            if self._accept(url):
                key = _url_key(url)
                if key not in found:
                    found.append(key)
        return found

    def _raw_path(self, content_hash: str, fetched_at: str) -> Path:
        stamp = datetime.fromisoformat(fetched_at)
        return (
            self.raw_dir
            / self.source.key
            / f"{stamp.year:04d}"
            / f"{stamp.month:02d}"
            / f"{content_hash}.html"
        )

    def crawl(self, limit: int = 50, discover: bool = True) -> list[RawPageRecord]:
        queue: deque[tuple[str, int]] = deque((seed, 0) for seed in self.source.seeds)
        visited: set[str] = set()
        seen_hashes: dict[str, str] = {}
        records: list[RawPageRecord] = []
        accepted = 0

        while queue and accepted < limit:
            url, depth = queue.popleft()
            key = _url_key(url)
            if key in visited:
                continue
            visited.add(key)
            if len(visited) > max(limit * 12, 120):
                break

            try:
                result = self.fetcher.fetch(url)
            except Exception as exc:  # RobotsDenied / FetchError 都记录后继续
                records.append(
                    RawPageRecord(
                        url=url,
                        source=self.source.key,
                        fetched_at=datetime.now(timezone.utc).isoformat(),
                        content_hash="",
                        status="FAILED",
                        error=str(exc)[:300],
                    )
                )
                continue

            page = parse_html(result.text)
            plain = re.sub(r"\s+", " ", page.plain_text).strip()
            if len(plain) < 40:
                records.append(
                    RawPageRecord(
                        url=url,
                        source=self.source.key,
                        title=page.title,
                        fetched_at=result.fetched_at,
                        content_hash="",
                        status="FAILED",
                        error="正文为空（可能需要 JS 渲染）",
                    )
                )
                continue

            content_hash = _sha1(plain)
            title = page.title or urlsplit(url).path.rsplit("/", 1)[-1]

            if content_hash in seen_hashes:
                records.append(
                    RawPageRecord(
                        url=url,
                        source=self.source.key,
                        title=title,
                        fetched_at=result.fetched_at,
                        content_hash=content_hash,
                        raw_path=seen_hashes[content_hash],
                        status="DUPLICATE",
                        status_code=result.status_code,
                        from_cache=result.from_cache,
                        error="页面内容与已抓取页面相同",
                    )
                )
            else:
                raw_path = self._raw_path(content_hash, result.fetched_at)
                if not raw_path.exists():
                    raw_path.parent.mkdir(parents=True, exist_ok=True)
                    raw_path.write_text(result.text, encoding="utf-8", newline="\n")
                seen_hashes[content_hash] = str(raw_path)
                records.append(
                    RawPageRecord(
                        url=url,
                        source=self.source.key,
                        title=title,
                        fetched_at=result.fetched_at,
                        content_hash=content_hash,
                        raw_path=str(raw_path),
                        status="CACHED" if result.from_cache else "FETCHED",
                        status_code=result.status_code,
                        from_cache=result.from_cache,
                    )
                )
                accepted += 1

            if discover and depth < self.source.max_depth:
                for link in self._discover(result.text, url):
                    if link not in visited:
                        queue.append((link, depth + 1))

        return records
