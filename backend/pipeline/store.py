"""入库与审核状态机（设计文档 2.7 / 2.8）。

入库默认 PENDING，人工审核 APPROVED 后才允许 PUBLISHED；
以 node_key 为唯一键做幂等 upsert，重复执行不产生脏数据。
"""

from __future__ import annotations

import hashlib
import math
from typing import Any

from sqlalchemy import select

from app.models import InterviewQuestion, KnowledgeNode, Quiz, RawPage, ReviewTask
from pipeline.models import RawPageRecord, ValidatedCandidate

DEFAULT_JOB_ROLE = "FLIGHT_CONTROL_ENGINEER"

REVIEW_STATUS = {
    "pending": "PENDING",
    "approved": "APPROVED",
    "rejected": "REJECTED",
    "published": "PUBLISHED",
    "merged": "MERGED",
}


def _sha1(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def node_id_for(node_key: str) -> str:
    return "kn_p_" + _sha1(node_key)[:12]


def _review_id(node_key: str) -> str:
    """一个 node_key 对应一条审核记录，重复入库只更新不新增。"""
    return "rt_" + _sha1(node_key)[:16]


def save_raw_pages(db, run_id: str, records: list[RawPageRecord]) -> dict[str, int]:
    counts = {"fetched": 0, "cached": 0, "duplicate": 0, "failed": 0}
    for record in records:
        page_id = "rp_" + _sha1(record.url)[:16]
        page = db.get(RawPage, page_id)
        if page is None:
            page = RawPage(id=page_id, url=record.url, source=record.source)
            db.add(page)
        page.title = record.title[:256]
        page.content_hash = record.content_hash
        page.raw_path = record.raw_path
        page.status = record.status
        page.status_code = record.status_code
        page.run_id = run_id
        if record.status == "FETCHED":
            counts["fetched"] += 1
        elif record.status == "CACHED":
            counts["cached"] += 1
        elif record.status == "DUPLICATE":
            counts["duplicate"] += 1
        else:
            counts["failed"] += 1
    db.flush()
    return counts


def _node_map(db) -> dict[str, KnowledgeNode]:
    nodes = db.scalars(select(KnowledgeNode)).all()
    return {node.node_key: node for node in nodes}


def _write_children(db, node: KnowledgeNode, candidate: ValidatedCandidate) -> None:
    payload = candidate.node
    if payload is None:
        return
    for quiz in list(node.quizzes):
        db.delete(quiz)
    for question in list(node.interview_questions):
        db.delete(question)
    db.flush()

    for quiz in payload.quizzes:
        db.add(
            Quiz(
                id="q_p_" + _sha1(f"{candidate.node_key}|{quiz.stem}")[:12],
                node_id=node.id,
                question=quiz.stem,
                options=list(quiz.options),
                answer_index=quiz.answer_index,
                explanation=quiz.explanation,
            )
        )
    interview = payload.interview_question
    if interview is not None:
        db.add(
            InterviewQuestion(
                id="iq_p_" + _sha1(f"{candidate.node_key}|{interview.question}")[:12],
                node_id=node.id,
                job_role=DEFAULT_JOB_ROLE,
                dimension="KNOWLEDGE",
                difficulty=candidate.difficulty,
                question=interview.question,
                reference_answer=interview.reference_answer,
                rubric_keywords=list(interview.rubric_keywords),
                follow_up_seeds=list(interview.follow_up_seeds),
                source_url=candidate.source_url,
            )
        )


def _upsert_task(
    db,
    node: KnowledgeNode,
    candidate: ValidatedCandidate,
    run_id: str,
    status: str | None = "PENDING",
    reason: str = "",
) -> ReviewTask:
    task = db.get(ReviewTask, _review_id(candidate.node_key))
    if task is None:
        task = ReviewTask(
            id=_review_id(candidate.node_key),
            node_key=candidate.node_key,
            node_id=node.id,
            run_id=run_id,
        )
        db.add(task)
    task.node_id = node.id
    task.run_id = run_id
    if status is not None:
        task.status = status
    task.warnings = candidate.warnings
    task.source_url = candidate.source_url
    if reason:
        task.reason = reason
    return task


def save_candidates(db, candidates: list[ValidatedCandidate], run_id: str) -> dict[str, int]:
    counts = {
        "created": 0,
        "updated": 0,
        "skipped": 0,
        "invalid": 0,
        "duplicate": 0,
        "merge_candidate": 0,
    }
    nodes = _node_map(db)

    for candidate in candidates:
        if candidate.status == "INVALID":
            counts["invalid"] += 1
            continue
        if candidate.status == "DUPLICATE":
            counts["duplicate"] += 1
            continue

        existing = nodes.get(candidate.node_key)
        if existing is None:
            node = KnowledgeNode(
                id=node_id_for(candidate.node_key),
                node_key=candidate.node_key,
                title=candidate.title[:128],
                category=candidate.category,
                difficulty=candidate.difficulty,
                content_markdown=candidate.content_markdown,
                source_url=candidate.source_url,
                content_hash=candidate.content_hash,
                status="PENDING",
            )
            db.add(node)
            db.flush()
            _write_children(db, node, candidate)
            _upsert_task(db, node, candidate, run_id)
            nodes[candidate.node_key] = node
            counts["created"] += 1
            continue

        if existing.status == "PUBLISHED":
            # 已发布节点的另一来源版本进入合并候选，由人工裁决
            _upsert_task(
                db,
                existing,
                candidate,
                run_id,
                reason="合并候选：已存在同 node_key 的已发布节点",
            )
            counts["merge_candidate"] += 1
            continue

        if existing.content_hash == candidate.content_hash:
            # 内容未变：保留既有审核状态，只刷新自动校验告警
            _upsert_task(db, existing, candidate, run_id, status=None)
            counts["skipped"] += 1
            continue

        existing.title = candidate.title[:128]
        existing.category = candidate.category
        existing.difficulty = candidate.difficulty
        existing.content_markdown = candidate.content_markdown
        existing.source_url = candidate.source_url
        existing.content_hash = candidate.content_hash
        existing.status = "PENDING"
        db.flush()
        db.refresh(existing)
        _write_children(db, existing, candidate)
        _upsert_task(db, existing, candidate, run_id)
        counts["updated"] += 1

    db.flush()
    return counts


def get_node(db, node_id: str) -> KnowledgeNode | None:
    return db.get(KnowledgeNode, node_id)


def _latest_task(db, node_id: str) -> ReviewTask | None:
    return db.scalar(
        select(ReviewTask)
        .where(ReviewTask.node_id == node_id)
        .order_by(ReviewTask.updated_at.desc())
    )


def approve_node(db, node_id: str, reviewer: str | None = None) -> KnowledgeNode:
    node = db.get(KnowledgeNode, node_id)
    if node is None:
        raise ValueError(f"知识点 {node_id} 不存在")
    if node.status == "PUBLISHED":
        return node
    if node.status == "REJECTED":
        raise ValueError("已驳回的条目需重新入库后再审核")
    node.status = "APPROVED"
    task = _latest_task(db, node_id)
    if task is not None:
        task.status = "APPROVED"
        task.reviewer = reviewer
    db.flush()
    return node


def reject_node(db, node_id: str, reason: str, reviewer: str | None = None) -> KnowledgeNode:
    node = db.get(KnowledgeNode, node_id)
    if node is None:
        raise ValueError(f"知识点 {node_id} 不存在")
    if node.status == "PUBLISHED":
        raise ValueError("已发布的知识点不支持直接驳回")
    node.status = "REJECTED"
    task = _latest_task(db, node_id)
    if task is not None:
        task.status = "REJECTED"
        task.reason = reason
        task.reviewer = reviewer
    db.flush()
    return node


def _clean_anchor(anchor: dict[str, Any] | None) -> dict[str, Any] | None:
    """校验并规整 3D 锚点：必须含有限数值 x/y/z，可选 partId。"""
    if anchor is None:
        return None
    if not isinstance(anchor, dict):
        raise ValueError("锚点必须是 JSON 对象")

    values: dict[str, float] = {}
    for key in ("x", "y", "z"):
        raw = anchor.get(key)
        if isinstance(raw, bool) or not isinstance(raw, (int, float)):
            raise ValueError(f"锚点缺少数值型 {key}")
        value = float(raw)
        if not math.isfinite(value):
            raise ValueError(f"锚点 {key} 必须是有限数值")
        values[key] = round(value, 3)

    part_id = anchor.get("partId")
    if part_id is not None:
        if not isinstance(part_id, str) or not part_id.strip():
            raise ValueError("partId 必须是非空字符串")
        values["partId"] = part_id.strip()[:64]

    return dict(sorted(values.items()))


def set_node_anchor(db, node_id: str, anchor: dict[str, Any] | None) -> KnowledgeNode:
    """人工审核时指定知识点对应的 3D 部件锚点（设计文档 2.11）。

    仅待审核 / 已通过可编辑；传 None 表示解除关联（未匹配 3D 部件的节点留空）。
    """
    node = db.get(KnowledgeNode, node_id)
    if node is None:
        raise ValueError(f"知识点 {node_id} 不存在")
    if node.status not in ("PENDING", "APPROVED"):
        raise ValueError("仅待审核或已通过的知识点可设置 3D 锚点")
    node.model_anchor = _clean_anchor(anchor)
    db.flush()
    return node


def publish_node(db, node_id: str, reviewer: str | None = None) -> KnowledgeNode:
    node = db.get(KnowledgeNode, node_id)
    if node is None:
        raise ValueError(f"知识点 {node_id} 不存在")
    if node.status != "APPROVED" and node.status != "PUBLISHED":
        raise ValueError("发布前必须先审核通过")
    node.status = "PUBLISHED"
    task = _latest_task(db, node_id)
    if task is not None:
        task.status = "PUBLISHED"
        task.reviewer = reviewer
    db.flush()
    return node
