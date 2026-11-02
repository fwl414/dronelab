"""抓取器：可识别 UA、遵守 robots.txt 与 Crawl-delay、按站点串行限速、本地缓存原始页面。

设计文档 2.4 / 2.10：Scrapy 的合规参数在这里以标准库最小实现落地，
避免为单源抓取引入额外运行依赖；后续换 Scrapy 时保持同样的 settings 语义即可。
"""

from __future__ import annotations

import gzip
import hashlib
import random
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from pipeline.config import CACHE_DIR, CrawlSettings


class FetchError(RuntimeError):
    pass


class RobotsDenied(FetchError):
    pass


@dataclass
class FetchResult:
    url: str
    status_code: int
    text: str
    fetched_at: str
    from_cache: bool
    cache_path: Path


def _sha1(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def _origin(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}"


class HttpFetcher:
    def __init__(
        self,
        settings: CrawlSettings | None = None,
        cache_dir: Path | None = None,
        sleep=time.sleep,
    ) -> None:
        self.settings = settings or CrawlSettings()
        self.cache_dir = cache_dir or CACHE_DIR
        self.pages_dir = self.cache_dir / "pages"
        self.pages_dir.mkdir(parents=True, exist_ok=True)
        self._robots: dict[str, list[tuple[bool, str]]] = {}
        self._robots_loaded: set[str] = set()
        self._last_request: dict[str, float] = {}
        self._sleep = sleep

    # ---------- robots.txt ----------
    def _load_robots(self, url: str) -> list[tuple[bool, str]]:
        origin = _origin(url)
        if origin in self._robots_loaded:
            return self._robots.get(origin, [])
        self._robots_loaded.add(origin)
        rules: list[tuple[bool, str]] = []
        try:
            text = self._request_text(f"{origin}/robots.txt", timeout=min(self.settings.timeout, 10))
        except FetchError:
            # robots 暂时取不到时不阻断抓取（与主流爬虫一致），下次任务会重新尝试
            self._robots[origin] = rules
            return rules

        agents: list[str] = []
        pending: list[tuple[bool, str]] = []
        for raw_line in text.splitlines():
            line = raw_line.split("#", 1)[0].strip()
            if not line or ":" not in line:
                continue
            key, _, value = line.partition(":")
            key = key.strip().lower()
            value = value.strip()
            if key == "user-agent":
                if agents and pending:
                    if self._agents_match(agents):
                        rules.extend(pending)
                    pending = []
                    agents = []
                agents.append(value.lower())
            elif key in {"allow", "disallow"} and agents:
                if value:
                    pending.append((key == "allow", value))
            elif key == "crawl-delay" and agents and self._agents_match(agents):
                # 站点自定义的 delay 取较大值，避免违反站点约定
                try:
                    delay = float(value)
                except ValueError:
                    continue
                self.settings = _with_delay(self.settings, delay)
        if agents and pending and self._agents_match(agents):
            rules.extend(pending)
        self._robots[origin] = rules
        return rules

    def _agents_match(self, agents: list[str]) -> bool:
        bot = "dfsils-bot"
        return any(agent == "*" or agent in bot for agent in agents)

    def can_fetch(self, url: str) -> bool:
        path = urllib.parse.urlsplit(url).path or "/"
        rules = self._load_robots(url)
        if not rules:
            return True
        best: tuple[int, bool] | None = None
        for allow, prefix in rules:
            if path.startswith(prefix):
                length = len(prefix)
                if best is None or length > best[0] or (length == best[0] and allow):
                    best = (length, allow)
        return True if best is None else best[1]

    # ---------- 请求 ----------
    def _request_text(self, url: str, timeout: float | None = None) -> str:
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": self.settings.user_agent,
                "Accept": "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.5",
                "Accept-Language": "en;q=0.9,zh;q=0.6",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout or self.settings.timeout) as response:
                data = response.read()
                if response.headers.get("Content-Encoding", "").lower() == "gzip":
                    data = gzip.decompress(data)
                charset = response.headers.get_content_charset() or "utf-8"
                return data.decode(charset, errors="replace")
        except urllib.error.HTTPError as exc:
            raise FetchError(f"HTTP {exc.code} {url}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise FetchError(f"网络错误 {url}: {exc}") from exc

    def _wait(self, url: str) -> None:
        host = urllib.parse.urlsplit(url).netloc
        last = self._last_request.get(host)
        if last is not None:
            wait = self.settings.download_delay + random.uniform(0, self.settings.delay_jitter)
            elapsed = time.monotonic() - last
            if elapsed < wait:
                self._sleep(wait - elapsed)
        self._last_request[host] = time.monotonic()

    def fetch(self, url: str, force: bool = False) -> FetchResult:
        key = _sha1(url)
        html_path = self.pages_dir / f"{key}.html"
        meta_path = self.pages_dir / f"{key}.json"

        if not force and html_path.exists():
            age_seconds = time.time() - html_path.stat().st_mtime
            if age_seconds <= self.settings.cache_days * 86400:
                fetched_at = datetime.fromtimestamp(
                    html_path.stat().st_mtime, tz=timezone.utc
                ).isoformat()
                return FetchResult(
                    url=url,
                    status_code=200,
                    text=html_path.read_text(encoding="utf-8", errors="replace"),
                    fetched_at=fetched_at,
                    from_cache=True,
                    cache_path=html_path,
                )

        if not self.can_fetch(url):
            raise RobotsDenied(f"robots.txt 禁止抓取 {url}")

        last_error: Exception | None = None
        for attempt in range(self.settings.retry_times + 1):
            self._wait(url)
            try:
                text = self._request_text(url)
            except FetchError as exc:
                last_error = exc
                if "HTTP 403" in str(exc) or "HTTP 429" in str(exc):
                    # 403/429 直接进入冷却，不在本次任务里硬扛
                    raise
                if attempt < self.settings.retry_times:
                    self._sleep(min(2.0 * (attempt + 1), 6.0))
                    continue
                raise
            html_path.write_text(text, encoding="utf-8", newline="\n")
            meta_path.write_text(
                f'{{"url": "{url}", "fetched_at": "{datetime.now(timezone.utc).isoformat()}"}}',
                encoding="utf-8",
            )
            return FetchResult(
                url=url,
                status_code=200,
                text=text,
                fetched_at=datetime.now(timezone.utc).isoformat(),
                from_cache=False,
                cache_path=html_path,
            )
        raise FetchError(f"抓取失败 {url}: {last_error}")


def _with_delay(settings: CrawlSettings, delay: float) -> CrawlSettings:
    from dataclasses import replace

    if delay <= settings.download_delay:
        return settings
    return replace(settings, download_delay=delay, delay_jitter=0.0)
