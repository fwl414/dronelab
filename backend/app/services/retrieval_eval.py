"""检索评测集加载与指标计算（P2：embedding / 重排 / 引用回溯的回归基线）。

评测集只覆盖 `app.seed` 里的 6 个精编知识点：题面与期望 node_key 存放在
`backend/eval/retrieval_eval.json`，语料直接取自 SEED_NODES，避免两处内容漂移。

指标口径：
- Recall@k：正样本的期望节点是否出现在前 k 个命中里；
- MRR：首个期望节点排名的倒数均值，未命中记 0；
- 负样本正确拒答率：没有任何命中的 `score` 达到 RAG_SCORE_THRESHOLD。
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models import KnowledgeNode
from app.seed import SEED_NODES
from app.services.embeddings import EmbeddingClient
from app.services.knowledge_search import RAG_SCORE_THRESHOLD, search_knowledge_with_mode

DEFAULT_DATASET = Path(__file__).resolve().parents[2] / "eval" / "retrieval_eval.json"


@dataclass(frozen=True)
class EvalDocument:
    node_key: str
    title: str
    category: str
    difficulty: int
    content_markdown: str


@dataclass(frozen=True)
class EvalQuestion:
    id: str
    query: str
    expected_node_keys: tuple[str, ...]
    note: str = ""

    @property
    def is_negative(self) -> bool:
        return not self.expected_node_keys


@dataclass
class QuestionResult:
    id: str
    query: str
    note: str
    expected: tuple[str, ...]
    hits: tuple[str, ...]
    top_score: float
    rank: int | None
    passed: bool

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "query": self.query,
            "note": self.note,
            "expected": list(self.expected),
            "hits": list(self.hits),
            "topScore": round(self.top_score, 3),
            "rank": self.rank,
            "passed": self.passed,
        }


@dataclass
class EvalSummary:
    total: int
    positives: int
    negatives: int
    recall_at_1: float
    recall_at_3: float
    recall_at_5: float
    mrr: float
    negative_accuracy: float
    passed: int
    rag_modes: tuple[str, ...]
    results: list[QuestionResult] = field(default_factory=list)

    @property
    def pass_rate(self) -> float:
        return self.passed / self.total if self.total else 0.0

    def as_dict(self) -> dict[str, Any]:
        return {
            "total": self.total,
            "positives": self.positives,
            "negatives": self.negatives,
            "recallAt1": round(self.recall_at_1, 3),
            "recallAt3": round(self.recall_at_3, 3),
            "recallAt5": round(self.recall_at_5, 3),
            "mrr": round(self.mrr, 3),
            "negativeAccuracy": round(self.negative_accuracy, 3),
            "passRate": round(self.pass_rate, 3),
            "ragModes": list(self.rag_modes),
            "results": [result.as_dict() for result in self.results],
        }


def _documents_from_seed() -> list[EvalDocument]:
    return [
        EvalDocument(
            node_key=spec["node_key"],
            title=spec["title"],
            category=spec["category"],
            difficulty=spec["difficulty"],
            content_markdown=spec["content_markdown"],
        )
        for spec in SEED_NODES
    ]


def load_dataset(path: str | Path | None = None) -> tuple[list[EvalDocument], list[EvalQuestion]]:
    """读取评测题并校验：题号唯一、期望节点必须出现在种子语料里。"""
    dataset_path = Path(path) if path is not None else DEFAULT_DATASET
    raw = json.loads(dataset_path.read_text(encoding="utf-8"))
    questions = [
        EvalQuestion(
            id=item["id"],
            query=item["query"],
            expected_node_keys=tuple(item.get("expected_node_keys", [])),
            note=item.get("note", ""),
        )
        for item in raw["questions"]
    ]
    documents = _documents_from_seed()

    ids = [question.id for question in questions]
    if len(ids) != len(set(ids)):
        raise ValueError("评测题 id 存在重复")
    known_keys = {document.node_key for document in documents}
    unknown = {
        key
        for question in questions
        for key in question.expected_node_keys
        if key not in known_keys
    }
    if unknown:
        raise ValueError(f"评测题引用了不存在的 node_key：{sorted(unknown)}")
    return documents, questions


def build_eval_session(documents: list[EvalDocument]) -> Session:
    """在内存 SQLite 中装入评测语料，保证结果不受本地 dfsils.db 状态影响。"""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    session = factory()
    for index, document in enumerate(documents):
        session.add(
            KnowledgeNode(
                id=f"eval_{index:02d}",
                node_key=document.node_key,
                title=document.title,
                category=document.category,
                difficulty=document.difficulty,
                content_markdown=document.content_markdown,
                status="PUBLISHED",
            )
        )
    session.commit()
    return session


def evaluate(
    documents: list[EvalDocument],
    questions: list[EvalQuestion],
    *,
    limit: int = 5,
    threshold: float = RAG_SCORE_THRESHOLD,
    embedder: EmbeddingClient | None = None,
) -> EvalSummary:
    """逐题检索并汇总 Recall@k / MRR / 负样本正确拒答率。"""
    session = build_eval_session(documents)
    results: list[QuestionResult] = []
    modes: set[str] = set()
    try:
        for question in questions:
            hits, mode = search_knowledge_with_mode(
                session, question.query, limit=limit, embedder=embedder
            )
            modes.add(mode)
            keys = tuple(hit["node_key"] for hit in hits)
            top_score = float(hits[0]["score"]) if hits else 0.0

            if question.is_negative:
                rank = None
                # 负样本必须整体低于依据阈值，任何一条达标都算误召回
                passed = top_score < threshold
            else:
                rank = next(
                    (
                        index + 1
                        for index, key in enumerate(keys)
                        if key in question.expected_node_keys
                    ),
                    None,
                )
                passed = rank is not None and rank <= limit

            results.append(
                QuestionResult(
                    id=question.id,
                    query=question.query,
                    note=question.note,
                    expected=question.expected_node_keys,
                    hits=keys,
                    top_score=top_score,
                    rank=rank,
                    passed=passed,
                )
            )
    finally:
        session.close()

    positives = [result for result in results if result.expected]
    negatives = [result for result in results if not result.expected]
    positive_count = len(positives) or 1
    negative_count = len(negatives) or 1

    def _recall(k: int) -> float:
        return sum(1 for item in positives if item.rank is not None and item.rank <= k) / positive_count

    return EvalSummary(
        total=len(results),
        positives=len(positives),
        negatives=len(negatives),
        recall_at_1=_recall(1),
        recall_at_3=_recall(3),
        recall_at_5=_recall(5),
        mrr=sum(1.0 / item.rank for item in positives if item.rank) / positive_count,
        negative_accuracy=sum(1 for item in negatives if item.passed) / negative_count,
        passed=sum(1 for item in results if item.passed),
        rag_modes=tuple(sorted(modes)),
        results=results,
    )
