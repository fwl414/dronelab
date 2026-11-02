"""管道编排：阶段化运行 + 产物落盘 + 断点重跑（设计文档 2.3）。

`--from-stage` 从上一阶段产物继续，不重复请求源站。
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select

from app.models import KnowledgeNode
from pipeline.artifacts import read_json, read_jsonl, write_json, write_jsonl
from pipeline.config import (
    RUN_STAGES,
    RUNS_DIR,
    CrawlSettings,
)
from pipeline.models import (
    Chunk,
    ParsedDoc,
    RawPageRecord,
    RunSummary,
    StageInfo,
    StructuredRecord,
    ValidatedCandidate,
)
from pipeline.parsers.html_to_md import parse_html
from pipeline.parsers.normalize import clean_markdown, chunk_document, sha1
from pipeline.sources import get_source
from pipeline.spiders.base import HttpFetcher
from pipeline.spiders.docs import DocSpider
from pipeline.store import save_candidates, save_raw_pages
from pipeline.structurers import build_structurizer
from pipeline.validators import validate_record

ARTIFACTS = {
    "crawl": "raw/index.jsonl",
    "parse": "parsed.jsonl",
    "normalize": "chunks.jsonl",
    "structurize": "structured.jsonl",
    "validate": "validated.jsonl",
    "store": "store.json",
}


@dataclass
class RunOptions:
    source: str = "px4"
    limit: int = 50
    run_id: str | None = None
    from_stage: str = "crawl"
    discover: bool = True
    persist: bool = True
    structurizer_mode: str = "auto"
    crawl_delay: float | None = None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class PipelineRunner:
    def __init__(
        self,
        db,
        options: RunOptions | None = None,
        fetcher=None,
        structurizer=None,
        runs_dir: Path | None = None,
        raw_dir: Path | None = None,
    ) -> None:
        self.db = db
        self.options = options or RunOptions()
        self.source = get_source(self.options.source)
        if self.options.from_stage not in RUN_STAGES:
            raise ValueError(f"未知阶段 {self.options.from_stage}，可选：{', '.join(RUN_STAGES)}")
        self.run_id = self.options.run_id or self._new_run_id()
        self.runs_dir = runs_dir or RUNS_DIR
        self.raw_dir = raw_dir
        self.run_dir = self.runs_dir / self.run_id
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.summary = self._load_summary()

        settings = CrawlSettings()
        if self.options.crawl_delay is not None:
            from dataclasses import replace

            settings = replace(settings, download_delay=self.options.crawl_delay, delay_jitter=0.0)
        self.crawl_settings = settings
        self.fetcher = fetcher or HttpFetcher(settings)
        self.structurizer = structurizer or build_structurizer(self.options.structurizer_mode)
        self.summary.structurizer = self.structurizer.name
        self.summary.degraded = self.structurizer.degraded

    def _new_run_id(self) -> str:
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        suffix = hashlib.sha1(
            f"{self.options.source}|{self.options.limit}|{_now()}".encode("utf-8")
        ).hexdigest()[:4]
        return f"{stamp}-{suffix}"

    def _load_summary(self) -> RunSummary:
        path = self.run_dir / "run.json"
        if path.exists():
            summary = RunSummary.model_validate(read_json(path))
        else:
            summary = RunSummary(
                run_id=self.run_id,
                source=self.options.source,
                options={
                    "source": self.options.source,
                    "limit": self.options.limit,
                    "discover": self.options.discover,
                    "structurizer": self.options.structurizer_mode,
                },
            )
        for stage in RUN_STAGES:
            summary.stages.setdefault(stage, StageInfo())
        return summary

    # ---------- 落盘 ----------
    def _path(self, stage: str) -> Path:
        return self.run_dir / ARTIFACTS[stage]

    def _write_summary(self) -> None:
        self.summary.updated_at = _now()
        write_json(self.run_dir / "run.json", self.summary)

    def _stage(self, stage: str) -> None:
        info = self.summary.stages[stage]
        info.status = "running"
        info.started_at = _now()
        info.error = None
        self._write_summary()
        try:
            detail = getattr(self, f"_{stage}")(info)
            info.detail = detail or {}
            info.count = info.detail.get("count", 0)
            info.status = "success"
        except Exception as exc:
            info.status = "failed"
            info.error = str(exc)[:500]
            self.summary.status = "failed"
            self.summary.error = str(exc)[:500]
            self._write_summary()
            raise
        finally:
            info.finished_at = _now()
            self._write_summary()

    # ---------- 各阶段 ----------
    def _crawl(self, info: StageInfo) -> dict:
        spider = DocSpider(self.fetcher, self.source, self.crawl_settings, raw_dir=self.raw_dir)
        records = spider.crawl(limit=self.options.limit, discover=self.options.discover)
        write_jsonl(self._path("crawl"), records)
        detail = {
            "count": sum(1 for record in records if record.status in {"FETCHED", "CACHED"}),
            "pages": len(records),
            "failed": sum(1 for record in records if record.status == "FAILED"),
            "duplicate": sum(1 for record in records if record.status == "DUPLICATE"),
        }
        if self.options.persist:
            detail.update(save_raw_pages(self.db, self.run_id, records))
        return detail

    def _parse(self, info: StageInfo) -> dict:
        records = read_jsonl(self._path("crawl"), RawPageRecord)
        docs: list[ParsedDoc] = []
        seen: set[str] = set()
        skipped = 0
        for record in records:
            if record.status not in {"FETCHED", "CACHED"}:
                continue
            path = Path(record.raw_path)
            if not path.exists():
                skipped += 1
                continue
            page = parse_html(path.read_text(encoding="utf-8", errors="replace"))
            markdown = clean_markdown(page.markdown)
            if len(markdown) < 60:
                skipped += 1
                continue
            content_hash = record.content_hash or sha1(markdown)
            if content_hash in seen:
                skipped += 1
                continue
            seen.add(content_hash)
            docs.append(
                ParsedDoc(
                    url=record.url,
                    source=record.source,
                    title=page.title or record.title,
                    updated_at=page.updated_at,
                    markdown=markdown,
                    content_hash=content_hash,
                    fetched_at=record.fetched_at,
                    raw_path=record.raw_path,
                )
            )
        write_jsonl(self._path("parse"), docs)
        return {"count": len(docs), "skipped": skipped}

    def _normalize(self, info: StageInfo) -> dict:
        docs = read_jsonl(self._path("parse"), ParsedDoc)
        chunks: list[Chunk] = []
        for doc in docs:
            chunks.extend(chunk_document(doc))
        write_jsonl(self._path("normalize"), chunks)
        return {"count": len(chunks), "docs": len(docs)}

    def _structurize(self, info: StageInfo) -> dict:
        chunks = read_jsonl(self._path("normalize"), Chunk)
        records: list[StructuredRecord] = []
        failed: list[dict] = []
        for chunk in chunks:
            try:
                node = self.structurizer.structurize(chunk)
            except Exception as exc:  # 单块失败不影响整轮，落入 failed_structuring
                failed.append({"chunk_id": chunk.id, "error": str(exc)[:300]})
                continue
            records.append(
                StructuredRecord(
                    chunk=chunk,
                    node=node,
                    degraded=self.structurizer.degraded,
                    structurizer=self.structurizer.name,
                    note=getattr(self.structurizer, "note", ""),
                )
            )
        write_jsonl(self._path("structurize"), records)
        write_jsonl(self.run_dir / "failed_structuring.jsonl", failed)
        return {"count": len(records), "failed": len(failed)}

    def _validate(self, info: StageInfo) -> dict:
        records = read_jsonl(self._path("structurize"), StructuredRecord)
        nodes = list(self.db.scalars(select(KnowledgeNode)).all()) if self.options.persist else []
        existing_keys = {node.node_key: node.content_hash or "" for node in nodes}
        existing_hashes = {
            node.content_hash: node.node_key for node in nodes if node.content_hash
        }
        seen: dict[str, str] = {}
        candidates: list[ValidatedCandidate] = []
        for record in records:
            candidate = validate_record(record, existing_keys, existing_hashes, seen)
            if candidate.status != "DUPLICATE":
                seen.setdefault(candidate.node_key, candidate.content_hash)
            candidates.append(candidate)
        write_jsonl(self._path("validate"), candidates)
        counts = {"READY": 0, "NEEDS_REVIEW": 0, "DUPLICATE": 0, "INVALID": 0}
        for candidate in candidates:
            counts[candidate.status] += 1
        return {
            "count": len(candidates),
            "ready": counts["READY"],
            "needs_review": counts["NEEDS_REVIEW"],
            "duplicate": counts["DUPLICATE"],
            "invalid": counts["INVALID"],
        }

    def _store(self, info: StageInfo) -> dict:
        candidates = read_jsonl(self._path("validate"), ValidatedCandidate)
        if not self.options.persist:
            write_json(self._path("store"), {"persisted": False})
            return {"count": 0, "persisted": 0}
        counts = save_candidates(self.db, candidates, self.run_id)
        self.db.commit()
        counts["persisted"] = 1
        counts["count"] = counts.get("created", 0) + counts.get("updated", 0)
        write_json(self._path("store"), counts)
        return counts

    # ---------- 入口 ----------
    def run(self) -> RunSummary:
        start = RUN_STAGES.index(self.options.from_stage)
        if start > 0:
            previous = ARTIFACTS[RUN_STAGES[start - 1]]
            if not (self.run_dir / previous).exists():
                raise ValueError(
                    f"缺少上一阶段产物 {previous}，无法从 {self.options.from_stage} 重跑"
                )
        self.summary.status = "running"
        self._write_summary()
        try:
            for stage in RUN_STAGES[start:]:
                self._stage(stage)
                self.summary.stats.update(
                    {f"{stage}_{key}": value for key, value in self.summary.stages[stage].detail.items() if isinstance(value, int)}
                )
        except Exception:
            raise
        else:
            self.summary.status = "success"
            self._write_summary()
        return self.summary


def run_pipeline(db, options: RunOptions | None = None, **kwargs) -> RunSummary:
    return PipelineRunner(db, options, **kwargs).run()


def list_runs(runs_dir: Path | None = None) -> list[RunSummary]:
    root = runs_dir or RUNS_DIR
    if not root.exists():
        return []
    runs: list[RunSummary] = []
    for path in root.iterdir():
        summary_path = path / "run.json"
        if not summary_path.is_file():
            continue
        try:
            runs.append(RunSummary.model_validate(read_json(summary_path)))
        except (ValueError, OSError):
            continue
    runs.sort(key=lambda item: item.created_at, reverse=True)
    return runs


def load_run(run_id: str, runs_dir: Path | None = None) -> RunSummary | None:
    path = (runs_dir or RUNS_DIR) / run_id / "run.json"
    if not path.exists():
        return None
    return RunSummary.model_validate(read_json(path))
