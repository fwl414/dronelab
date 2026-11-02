"""运行检索评测集并输出 Recall@k / MRR / 负样本拒答率。

用法（在 backend 目录下）：
    .venv\\Scripts\\python.exe scripts\\eval_retrieval.py
    .venv\\Scripts\\python.exe scripts\\eval_retrieval.py --json
    .venv\\Scripts\\python.exe scripts\\eval_retrieval.py --min-recall5 0.9 --min-mrr 0.7

配置了 DFSILS_EMBEDDING_API_KEY 时会自动走外部 embedding；未配置则使用本地
TF-IDF 特征哈希，两者都在同一份评测集上对比指标。
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.knowledge_search import RAG_SCORE_THRESHOLD
from app.services.retrieval_eval import DEFAULT_DATASET, EvalSummary, evaluate, load_dataset


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="DFSILS 知识检索评测")
    parser.add_argument(
        "--dataset",
        type=Path,
        default=DEFAULT_DATASET,
        help="评测题 JSON 路径，默认 backend/eval/retrieval_eval.json",
    )
    parser.add_argument("--limit", type=int, default=5, help="每题返回的命中数")
    parser.add_argument(
        "--threshold",
        type=float,
        default=RAG_SCORE_THRESHOLD,
        help="负样本拒答阈值，默认 0.45",
    )
    parser.add_argument("--json", action="store_true", help="输出完整 JSON 结果")
    parser.add_argument("--min-recall5", type=float, default=None, help="Recall@5 下限，低于则退出码 1")
    parser.add_argument("--min-mrr", type=float, default=None, help="MRR 下限")
    parser.add_argument("--min-negative", type=float, default=None, help="负样本正确拒答率下限")
    return parser.parse_args()


def _print_report(summary: EvalSummary, threshold: float) -> None:
    print(
        f"检索评测：{summary.total} 题（正样本 {summary.positives} / 负样本 {summary.negatives}），"
        f"模式 {'、'.join(summary.rag_modes) or '-'}"
    )
    print(f"Recall@1 {summary.recall_at_1:.3f}  Recall@3 {summary.recall_at_3:.3f}  "
          f"Recall@5 {summary.recall_at_5:.3f}")
    print(f"MRR {summary.mrr:.3f}  负样本正确拒答率 {summary.negative_accuracy:.3f}  "
          f"整体通过 {summary.passed}/{summary.total}")
    print("")
    for item in summary.results:
        if item.expected:
            rank_text = f"rank={item.rank}" if item.rank else "未命中"
            detail = f"{rank_text} score={item.top_score:.2f}"
        else:
            detail = f"score={item.top_score:.2f} (<{threshold:.2f})"
        mark = "PASS" if item.passed else "FAIL"
        print(f"[{mark}] {item.id} {detail}  {item.query}")
        if not item.passed:
            print(f"       期望：{', '.join(item.expected) or '无（负样本）'}")
            print(f"       实际：{', '.join(item.hits) or '无命中'}")


def main() -> int:
    args = _parse_args()
    documents, questions = load_dataset(args.dataset)
    summary = evaluate(
        documents,
        questions,
        limit=args.limit,
        threshold=args.threshold,
    )

    if args.json:
        print(json.dumps(summary.as_dict(), ensure_ascii=False, indent=2))
    else:
        _print_report(summary, args.threshold)

    failures: list[str] = []
    if args.min_recall5 is not None and summary.recall_at_5 < args.min_recall5:
        failures.append(f"Recall@5 {summary.recall_at_5:.3f} < {args.min_recall5}")
    if args.min_mrr is not None and summary.mrr < args.min_mrr:
        failures.append(f"MRR {summary.mrr:.3f} < {args.min_mrr}")
    if args.min_negative is not None and summary.negative_accuracy < args.min_negative:
        failures.append(
            f"负样本正确拒答率 {summary.negative_accuracy:.3f} < {args.min_negative}"
        )
    if failures:
        print("\n指标未达标：" + "；".join(failures))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
