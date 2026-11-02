"""管道命令行入口。

    python -m pipeline.cli run --source px4 --limit 50
    python -m pipeline.cli run --run-id 20260101-020000-abcd --from-stage normalize
    python -m pipeline.cli runs
    python -m pipeline.cli show <run_id>
"""

from __future__ import annotations

import argparse
import json
import sys

from app.core.database import Base, SessionLocal, engine
from pipeline.config import RUN_STAGES
from pipeline.runner import PipelineRunner, RunOptions, list_runs, load_run


def _print_summary(summary) -> None:
    print(json.dumps(summary.model_dump(), ensure_ascii=False, indent=2, default=str))


def _cmd_run(args: argparse.Namespace) -> int:
    Base.metadata.create_all(bind=engine)
    options = RunOptions(
        source=args.source,
        limit=args.limit,
        run_id=args.run_id,
        from_stage=args.from_stage,
        discover=not args.no_discover,
        persist=not args.dry_run,
        structurizer_mode=args.structurizer,
        crawl_delay=args.delay,
    )
    with SessionLocal() as db:
        summary = PipelineRunner(db, options).run()
    _print_summary(summary)
    return 0 if summary.status == "success" else 1


def _cmd_runs(args: argparse.Namespace) -> int:
    runs = list_runs()
    if not runs:
        print("还没有运行记录")
        return 0
    print(f"{'run_id':<24}{'status':<10}{'source':<12}{'created_at'}")
    for run in runs[: args.limit]:
        print(f"{run.run_id:<24}{run.status:<10}{run.source:<12}{run.created_at}")
    return 0


def _cmd_show(args: argparse.Namespace) -> int:
    summary = load_run(args.run_id)
    if summary is None:
        print(f"找不到 run {args.run_id}", file=sys.stderr)
        return 1
    _print_summary(summary)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pipeline", description="DFSILS 数据采集管道")
    sub = parser.add_subparsers(dest="command", required=True)

    run = sub.add_parser("run", help="运行一次采集管道")
    run.add_argument("--source", default="px4", help="数据源 key（px4 / ardupilot / ros2）")
    run.add_argument("--limit", type=int, default=50, help="抓取页面数上限")
    run.add_argument("--run-id", default=None, help="复用已有 run 目录做断点重跑")
    run.add_argument("--from-stage", default="crawl", choices=RUN_STAGES)
    run.add_argument("--structurizer", default="auto", choices=["auto", "rule", "llm"])
    run.add_argument("--delay", type=float, default=None, help="覆盖下载间隔（秒，仅调试用）")
    run.add_argument("--no-discover", action="store_true", help="只抓种子页，不发现同站链接")
    run.add_argument("--dry-run", action="store_true", help="只产出文件，不写数据库")
    run.set_defaults(func=_cmd_run)

    runs = sub.add_parser("runs", help="列出历史运行")
    runs.add_argument("--limit", type=int, default=20)
    runs.set_defaults(func=_cmd_runs)

    show = sub.add_parser("show", help="查看单次运行摘要")
    show.add_argument("run_id")
    show.set_defaults(func=_cmd_show)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
