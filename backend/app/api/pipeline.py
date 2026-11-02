"""爬虫管道与审核后台 API（设计文档 2.7 / 2.8 / Sprint 5）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.models import KnowledgeNode, ReviewTask
from app.schemas.pipeline import (
    AnchorPatchIn,
    BatchApproveOut,
    CandidateDetailOut,
    CandidateInterviewOut,
    CandidateOut,
    CandidateQuizOut,
    PipelineRunRequest,
    ReviewActionIn,
)
from pipeline.models import RunSummary
from pipeline.runner import PipelineRunner, RunOptions, list_runs, load_run
from pipeline.store import approve_node, publish_node, reject_node, set_node_anchor

router = APIRouter(prefix="/api/pipeline", tags=["pipeline"])

REVIEWABLE_STATUSES = ("PENDING", "APPROVED", "PUBLISHED", "REJECTED", "MERGED")
# 降级标记只说明本轮无 LLM，不代表内容校验失败；批量通过时容忍这一项
AUTO_APPROVE_TOLERATED = {"degraded_rule_structuring"}


def _task_map(db: Session, node_ids: list[str]) -> dict[str, ReviewTask]:
    if not node_ids:
        return {}
    tasks = db.scalars(select(ReviewTask).where(ReviewTask.node_id.in_(node_ids))).all()
    # 同节点多条任务时取最近更新的一条
    result: dict[str, ReviewTask] = {}
    for task in tasks:
        current = result.get(task.node_id or "")
        if current is None or (task.updated_at and current.updated_at and task.updated_at > current.updated_at):
            result[task.node_id or ""] = task
    return result


def _to_out(node: KnowledgeNode, task: ReviewTask | None) -> CandidateOut:
    return CandidateOut(
        node_id=node.id,
        node_key=node.node_key,
        title=node.title,
        category=node.category,
        difficulty=node.difficulty,
        status=node.status,
        review_status=(task.status if task else node.status),
        warnings=list(task.warnings or []) if task else [],
        source_url=node.source_url,
        summary=(node.content_markdown or "")[:120],
        quiz_count=len(node.quizzes),
        has_interview=bool(node.interview_questions),
        model_anchor=node.model_anchor,
        updated_at=node.updated_at,
    )


def _to_detail(node: KnowledgeNode, task: ReviewTask | None) -> CandidateDetailOut:
    base = _to_out(node, task)
    return CandidateDetailOut(
        **base.model_dump(),
        content_markdown=node.content_markdown,
        quizzes=[
            CandidateQuizOut(
                id=quiz.id,
                question=quiz.question,
                options=list(quiz.options),
                answer_index=quiz.answer_index,
                explanation=quiz.explanation,
            )
            for quiz in node.quizzes
        ],
        interview_questions=[
            CandidateInterviewOut(
                id=question.id,
                question=question.question,
                rubric_keywords=list(question.rubric_keywords),
                reference_answer=question.reference_answer,
                follow_up_seeds=list(question.follow_up_seeds),
            )
            for question in node.interview_questions
        ],
    )


@router.post("/runs", response_model=RunSummary)
def create_run(payload: PipelineRunRequest, db: Session = Depends(get_db)) -> RunSummary:
    """同步跑一次小批量采集（API 限 20 页；全量 50 页请用 CLI）。"""
    options = RunOptions(
        source=payload.source,
        limit=payload.limit,
        discover=payload.discover,
        structurizer_mode=payload.structurizer,
    )
    return PipelineRunner(db, options).run()


@router.get("/runs", response_model=list[RunSummary])
def get_runs(limit: int = Query(default=20, ge=1, le=100)) -> list[RunSummary]:
    return list_runs()[:limit]


@router.get("/runs/{run_id}", response_model=RunSummary)
def get_run(run_id: str) -> RunSummary:
    summary = load_run(run_id)
    if summary is None:
        raise HTTPException(status_code=404, detail=f"运行记录 {run_id} 不存在")
    return summary


@router.get("/candidates", response_model=list[CandidateOut])
def list_candidates(
    status: str | None = Query(default=None, description="PENDING / APPROVED / PUBLISHED / REJECTED"),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[CandidateOut]:
    stmt = (
        select(KnowledgeNode)
        # 只列出经爬虫管道入库的候选，排除人工种子知识点
        .join(ReviewTask, ReviewTask.node_id == KnowledgeNode.id)
        .options(
            selectinload(KnowledgeNode.quizzes),
            selectinload(KnowledgeNode.interview_questions),
        )
        .order_by(KnowledgeNode.updated_at.desc(), KnowledgeNode.id)
        .limit(limit)
    )
    if status:
        stmt = stmt.where(KnowledgeNode.status == status.upper())
    else:
        stmt = stmt.where(KnowledgeNode.status.in_(REVIEWABLE_STATUSES))
    nodes = list(db.scalars(stmt))
    tasks = _task_map(db, [node.id for node in nodes])
    return [_to_out(node, tasks.get(node.id)) for node in nodes]


def _load_detail(db: Session, node_id: str) -> CandidateDetailOut:
    node = db.scalar(
        select(KnowledgeNode)
        .where(KnowledgeNode.id == node_id)
        .options(
            selectinload(KnowledgeNode.quizzes),
            selectinload(KnowledgeNode.interview_questions),
        )
    )
    if node is None:
        raise HTTPException(status_code=404, detail=f"知识点 {node_id} 不存在")
    task = db.scalar(
        select(ReviewTask)
        .where(ReviewTask.node_id == node_id)
        .order_by(ReviewTask.updated_at.desc())
    )
    return _to_detail(node, task)


@router.get("/candidates/{node_id}", response_model=CandidateDetailOut)
def get_candidate(node_id: str, db: Session = Depends(get_db)) -> CandidateDetailOut:
    return _load_detail(db, node_id)


@router.post("/candidates/{node_id}/approve", response_model=CandidateDetailOut)
def approve_candidate(
    node_id: str, payload: ReviewActionIn | None = None, db: Session = Depends(get_db)
) -> CandidateDetailOut:
    reviewer = payload.reviewer if payload else None
    try:
        approve_node(db, node_id, reviewer)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    db.commit()
    return _load_detail(db, node_id)


@router.post("/candidates/{node_id}/reject", response_model=CandidateDetailOut)
def reject_candidate(
    node_id: str, payload: ReviewActionIn | None = None, db: Session = Depends(get_db)
) -> CandidateDetailOut:
    reason = (payload.reason if payload else None) or "人工驳回"
    try:
        reject_node(db, node_id, reason, payload.reviewer if payload else None)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    db.commit()
    return _load_detail(db, node_id)


@router.post("/candidates/{node_id}/publish", response_model=CandidateDetailOut)
def publish_candidate(
    node_id: str, payload: ReviewActionIn | None = None, db: Session = Depends(get_db)
) -> CandidateDetailOut:
    try:
        publish_node(db, node_id, payload.reviewer if payload else None)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    db.commit()
    return _load_detail(db, node_id)


@router.patch("/candidates/{node_id}/anchor", response_model=CandidateDetailOut)
def update_candidate_anchor(
    node_id: str, payload: AnchorPatchIn, db: Session = Depends(get_db)
) -> CandidateDetailOut:
    """人工指定 / 解除知识点的 3D 部件锚点（设计文档 2.11）。"""
    if db.get(KnowledgeNode, node_id) is None:
        raise HTTPException(status_code=404, detail=f"知识点 {node_id} 不存在")
    try:
        set_node_anchor(db, node_id, payload.anchor.to_anchor() if payload.anchor else None)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    db.commit()
    return _load_detail(db, node_id)


@router.post("/candidates/batch-approve", response_model=BatchApproveOut)
def batch_approve(
    limit: int = Query(default=50, ge=1, le=200), db: Session = Depends(get_db)
) -> BatchApproveOut:
    """只批量通过「自动校验全绿」的条目（设计文档 2.7）。

    除降级标记外仍有告警的条目一律转人工，避免把质量风险直接放行。
    """
    nodes = list(
        db.scalars(
            select(KnowledgeNode)
            .where(KnowledgeNode.status == "PENDING")
            .order_by(KnowledgeNode.updated_at)
            .limit(limit * 3)
        )
    )
    tasks = _task_map(db, [node.id for node in nodes])
    approved: list[str] = []
    for node in nodes:
        task = tasks.get(node.id)
        warnings = set(task.warnings or []) if task else set()
        if warnings - AUTO_APPROVE_TOLERATED:
            continue
        approve_node(db, node.id, "auto-check")
        approved.append(node.id)
        if len(approved) >= limit:
            break
    db.commit()
    return BatchApproveOut(approved=len(approved), node_ids=approved)
