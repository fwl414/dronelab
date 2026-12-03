import json
import logging
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.llm import LLMError, LLMUnavailable
from app.models import InterviewQuestion, InterviewSession, User
from app.models.knowledge import utcnow
from app.schemas.interview import (
    InterviewAnswer,
    InterviewReportOut,
    InterviewSessionCreate,
    InterviewSessionOut,
    InterviewTurnOut,
)
from app.schemas.knowledge import InterviewQuestionOut
from app.services.interview_llm import evaluate_with_llm
from app.services.interview_scoring import MAX_FOLLOW_UPS, build_report, evaluate_answer
from app.services.knowledge_links import troubleshooting_for
from app.services.knowledge_search import retrieve_evidence

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/interview/sessions", tags=["interview"])

# 设计文档要求：最近 3 次会话抽过的题在本轮优先避开
RECENT_SESSIONS_TO_DEDUPE = 3

STATUS_IN_PROGRESS = "IN_PROGRESS"
STATUS_FINISHED = "FINISHED"
STATUS_ABORTED = "ABORTED"

# 设计文档状态机：AWAITING_ANSWER 超过 10 分钟未作答，自动跳过当前题目
SKIP_TIMEOUT = timedelta(minutes=10)


def _pick_questions(
    db: Session, user_id: str, job_role: str, count: int
) -> list[InterviewQuestion]:
    recent_rows = db.scalars(
        select(InterviewSession.question_ids)
        .where(InterviewSession.user_id == user_id, InterviewSession.job_role == job_role)
        .order_by(InterviewSession.created_at.desc())
        .limit(RECENT_SESSIONS_TO_DEDUPE)
    ).all()
    recent_ids = {qid for ids in recent_rows for qid in (ids or [])}

    pool = list(
        db.scalars(
            select(InterviewQuestion)
            .where(InterviewQuestion.job_role == job_role)
            .order_by(InterviewQuestion.difficulty, InterviewQuestion.id)
        )
    )
    fresh = [question for question in pool if question.id not in recent_ids]
    # 题库不足时允许重复使用最近出过的题，避免直接失败
    return (fresh + [question for question in pool if question.id in recent_ids])[:count]


def _next_question(db: Session, session: InterviewSession) -> InterviewQuestion | None:
    if session.turn_index >= len(session.question_ids):
        return None
    return db.get(InterviewQuestion, session.question_ids[session.turn_index])


def _pending_follow_up(session: InterviewSession) -> str | None:
    if not session.turns:
        return None
    last = session.turns[-1]
    return last.get("follow_up") if last.get("pending") else None


def _to_out(session: InterviewSession, question: InterviewQuestion | None) -> InterviewSessionOut:
    out = InterviewSessionOut.model_validate(session)
    out.next_question = InterviewQuestionOut.model_validate(question) if question else None
    out.pending_follow_up = _pending_follow_up(session)
    return out


def _score_answer(
    question: InterviewQuestion,
    answer: str,
    *,
    follow_up_count: int = 0,
    evidence: list[dict],
    low_evidence: bool,
):
    """优先走 LLM 评分；未配置 key 或调用失败时降级为规则评分，并如实记录 mode。"""
    try:
        return evaluate_with_llm(
            question,
            answer,
            follow_up_count=follow_up_count,
            evidence=evidence,
            low_evidence=low_evidence,
        )
    except (LLMUnavailable, LLMError) as exc:
        logger.info("LLM 评分不可用，降级规则评分：%s", exc)
        return evaluate_answer(
            question,
            answer,
            follow_up_count=follow_up_count,
            evidence=evidence,
            low_evidence=low_evidence,
        )


def _sync_total_score(db: Session, session: InterviewSession) -> None:
    session.total_score = float(build_report(db, session)["totalScore"])


def _finish(db: Session, session: InterviewSession) -> None:
    session.status = STATUS_FINISHED
    session.finished_at = utcnow()
    _sync_total_score(db, session)


def _clear_pending(turns: list[dict]) -> list[dict]:
    """结束/跳过时清掉待答追问；整体赋值以保证 JSON 列被判定为变更。"""
    return [
        {**turn, "pending": False, "follow_up": None} if turn.get("pending") else turn
        for turn in turns
    ]


def _parse_dt(value) -> datetime | None:
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value)
        except ValueError:
            return None
    else:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _last_activity_at(session: InterviewSession) -> datetime | None:
    """最近一次作答/跳过时间；没有 turn 时回退到会话创建时间。"""
    for turn in reversed(session.turns or []):
        for key in ("answered_at", "skipped_at"):
            stamp = _parse_dt(turn.get(key))
            if stamp is not None:
                return stamp
    created_at = session.created_at
    if created_at is not None and created_at.tzinfo is None:
        return created_at.replace(tzinfo=timezone.utc)
    return created_at


def _record_skip(
    db: Session, session: InterviewSession, question: InterviewQuestion | None, reason: str
) -> None:
    """跳过当前题目：待答追问直接放弃，否则写入 SKIPPED 记录并推进。"""
    last = session.turns[-1] if session.turns else None
    if last is not None and last.get("pending"):
        session.turns = [
            *session.turns[:-1],
            {
                **last,
                "pending": False,
                "follow_up": None,
                "follow_up_skipped": True,
                "skipped_at": utcnow().isoformat(),
                "skip_reason": reason,
            },
        ]
        session.turn_index += 1
        if session.turn_index >= len(session.question_ids):
            _finish(db, session)
        return

    if question is None:
        _finish(db, session)
        return

    stamp = utcnow().isoformat()
    turn = {
        "question_id": question.id,
        "question": question.question,
        "answer": "",
        "score": None,
        "dimensions": None,
        "hits": [],
        "misses": [],
        "feedback": "本题已跳过，未作答，不计入总分。",
        "sources": [],
        "evidence": [],
        "low_evidence": False,
        "follow_up_answers": [],
        "follow_up_count": 0,
        "follow_up": None,
        "pending": False,
        "mode": None,
        "status": "SKIPPED",
        "skip_reason": reason,
        "skipped_at": stamp,
    }
    session.turns = [*session.turns, turn]
    session.turn_index += 1
    if session.turn_index >= len(session.question_ids):
        _finish(db, session)


def _auto_skip_stale(db: Session, session: InterviewSession) -> bool:
    """读取/作答前补一次超时判定；返回是否发生了自动跳过。"""
    if session.status != STATUS_IN_PROGRESS:
        return False
    last_activity = _last_activity_at(session)
    if last_activity is None or utcnow() - last_activity < SKIP_TIMEOUT:
        return False
    _record_skip(db, session, _next_question(db, session), "TIMEOUT")
    return True


def _guard_active(session: InterviewSession) -> None:
    if session.status == STATUS_FINISHED:
        raise HTTPException(status_code=409, detail="该会话已结束")
    if session.status == STATUS_ABORTED:
        raise HTTPException(status_code=409, detail="该会话已中止，不能继续作答")


@router.post("", response_model=InterviewSessionOut, status_code=201)
def create_session(payload: InterviewSessionCreate, db: Session = Depends(get_db)) -> InterviewSessionOut:
    if db.get(User, payload.user_id) is None:
        raise HTTPException(status_code=404, detail=f"用户 {payload.user_id} 不存在")

    questions = _pick_questions(db, payload.user_id, payload.job_role, payload.question_count)
    if not questions:
        raise HTTPException(
            status_code=409, detail=f"题库中暂无 job_role={payload.job_role} 的题目"
        )

    session = InterviewSession(
        id=f"is_{uuid4().hex[:8]}",
        user_id=payload.user_id,
        job_role=payload.job_role,
        status="IN_PROGRESS",
        question_ids=[question.id for question in questions],
        turn_index=0,
        turns=[],
        total_score=0.0,
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return _to_out(session, questions[0])


@router.get("", response_model=list[InterviewSessionOut])
def list_sessions(
    user_id: str = Query(description="按用户查询历史会话"),
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[InterviewSessionOut]:
    sessions = db.scalars(
        select(InterviewSession)
        .where(InterviewSession.user_id == user_id)
        .order_by(InterviewSession.created_at.desc())
        .limit(limit)
    ).all()
    changed = False
    for session in sessions:
        if _auto_skip_stale(db, session):
            changed = True
    if changed:
        db.commit()
    return [_to_out(session, _next_question(db, session)) for session in sessions]


@router.get("/{session_id}", response_model=InterviewSessionOut)
def get_session(session_id: str, db: Session = Depends(get_db)) -> InterviewSessionOut:
    session = db.get(InterviewSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"面试会话 {session_id} 不存在")
    if _auto_skip_stale(db, session):
        db.commit()
    return _to_out(session, _next_question(db, session))


def _attach_troubleshooting(db: Session, report: dict) -> dict:
    """给每题首条依据挂上排查线索，复盘时可直接看到原因与处置。"""
    for item in report.get("perQuestion", []):
        evidence = item.get("evidence") or []
        if not evidence:
            continue
        node_id = evidence[0].get("node_id")
        if not node_id:
            continue
        hint = troubleshooting_for(db, node_id)
        if hint:
            item["troubleshooting"] = {
                "roles": hint["roles"],
                "symptoms": hint["symptoms"],
                "causes": hint["causes"],
                "actions": hint["actions"],
            }
    return report


@router.get("/{session_id}/report", response_model=InterviewReportOut)
def get_report(session_id: str, db: Session = Depends(get_db)) -> InterviewReportOut:
    session = db.get(InterviewSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"面试会话 {session_id} 不存在")
    if _auto_skip_stale(db, session):
        db.commit()
    return InterviewReportOut.model_validate(_attach_troubleshooting(db, build_report(db, session)))


@router.post("/{session_id}/finish", response_model=InterviewSessionOut)
def finish_session(session_id: str, db: Session = Depends(get_db)) -> InterviewSessionOut:
    session = db.get(InterviewSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"面试会话 {session_id} 不存在")
    _guard_active(session)

    session.turns = _clear_pending(session.turns or [])
    _finish(db, session)
    db.commit()
    db.refresh(session)
    return _to_out(session, None)


@router.post("/{session_id}/skip", response_model=InterviewSessionOut)
def skip_question(session_id: str, db: Session = Depends(get_db)) -> InterviewSessionOut:
    """手动跳过当前题目；已答题目不受影响。"""
    session = db.get(InterviewSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"面试会话 {session_id} 不存在")
    _guard_active(session)
    _auto_skip_stale(db, session)
    if session.status == STATUS_FINISHED:
        db.commit()
        db.refresh(session)
        return _to_out(session, None)

    _record_skip(db, session, _next_question(db, session), "MANUAL")
    db.commit()
    db.refresh(session)
    return _to_out(session, _next_question(db, session))


@router.post("/{session_id}/abort", response_model=InterviewSessionOut)
def abort_session(session_id: str, db: Session = Depends(get_db)) -> InterviewSessionOut:
    """中止面试：已答题目仍计入报告，跳过题不计分。"""
    session = db.get(InterviewSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"面试会话 {session_id} 不存在")
    _guard_active(session)

    session.turns = _clear_pending(session.turns or [])
    session.status = STATUS_ABORTED
    session.finished_at = utcnow()
    _sync_total_score(db, session)
    db.commit()
    db.refresh(session)
    return _to_out(session, None)


def _apply_answer(
    db: Session, session: InterviewSession, payload: InterviewAnswer
) -> InterviewSession:
    # 超时后答案不能顺延算到下一题：先把超时跳过落库，再要求前端刷新题目
    if _auto_skip_stale(db, session):
        db.commit()
        raise HTTPException(status_code=409, detail="本题等待超过 10 分钟已自动跳过，请刷新后再作答")

    question = _next_question(db, session)
    if question is None:
        _finish(db, session)
        db.commit()
        db.refresh(session)
        return session

    last = session.turns[-1] if session.turns else None

    # 追问回答：沿用上一题的上下文重新评分，答完再推进到下一题
    if last is not None and last.get("pending"):
        question = db.get(InterviewQuestion, last["question_id"]) or question
        combined = f"{last['answer']}\n{payload.answer}"
        follow_up_count = int(last.get("follow_up_count", 0)) + 1
        evidence, low_evidence, rag_mode = retrieve_evidence(
            db, question.question, question.rubric_keywords or [], combined
        )
        evaluation = _score_answer(
            question,
            combined,
            follow_up_count=follow_up_count,
            evidence=evidence,
            low_evidence=low_evidence,
        )
        follow_up = evaluation.follow_up if follow_up_count < MAX_FOLLOW_UPS else None

        turn = {
            **last,
            "answer": combined,
            "score": evaluation.score,
            "dimensions": evaluation.dimensions,
            "hits": evaluation.hits,
            "misses": evaluation.misses,
            "feedback": evaluation.feedback,
            "sources": evaluation.sources,
            "evidence": evaluation.evidence,
            "low_evidence": evaluation.low_evidence,
            "rag_mode": rag_mode,
            "follow_up_answers": [*last.get("follow_up_answers", []), payload.answer],
            "follow_up_count": follow_up_count,
            "follow_up": follow_up,
            "pending": bool(follow_up),
            "mode": evaluation.mode,
            "status": "ANSWERED",
            "answered_at": utcnow().isoformat(),
        }
        session.turns = [*session.turns[:-1], turn]

        if not follow_up:
            session.turn_index += 1
            if session.turn_index >= len(session.question_ids):
                _finish(db, session)

        db.commit()
        db.refresh(session)
        return session

    evidence, low_evidence, rag_mode = retrieve_evidence(
        db, question.question, question.rubric_keywords or [], payload.answer
    )
    evaluation = _score_answer(
        question,
        payload.answer,
        evidence=evidence,
        low_evidence=low_evidence,
    )
    turn = {
        "question_id": question.id,
        "question": question.question,
        "answer": payload.answer,
        "score": evaluation.score,
        "dimensions": evaluation.dimensions,
        "hits": evaluation.hits,
        "misses": evaluation.misses,
        "feedback": evaluation.feedback,
        "sources": evaluation.sources,
        "evidence": evaluation.evidence,
        "low_evidence": evaluation.low_evidence,
        "rag_mode": rag_mode,
        "follow_up_answers": [],
        "follow_up_count": 0,
        "follow_up": evaluation.follow_up,
        "pending": bool(evaluation.follow_up),
        "mode": evaluation.mode,
        "status": "ANSWERED",
        "answered_at": utcnow().isoformat(),
    }
    # JSON 字段必须整体赋值，原地 append 不会被 SQLAlchemy 判定为变更
    session.turns = [*session.turns, turn]

    if not evaluation.follow_up:
        session.turn_index += 1
        if session.turn_index >= len(session.question_ids):
            _finish(db, session)

    db.commit()
    db.refresh(session)
    return session


@router.post("/{session_id}/answer", response_model=InterviewSessionOut)
def submit_answer(
    session_id: str, payload: InterviewAnswer, db: Session = Depends(get_db)
) -> InterviewSessionOut:
    session = db.get(InterviewSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"面试会话 {session_id} 不存在")
    _guard_active(session)
    session = _apply_answer(db, session, payload)
    return _to_out(session, _next_question(db, session))


def _sse(event: str, data) -> str:
    """SSE 帧：event + JSON data（中文不转义，datetime 统一转 ISO 字符串）。"""
    payload = json.dumps(jsonable_encoder(data), ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


@router.post("/{session_id}/answer/stream")
def stream_answer(
    session_id: str, payload: InterviewAnswer, db: Session = Depends(get_db)
) -> StreamingResponse:
    """SSE 流式作答：start → evaluation → session →（report）→ done。

    评分本身是同步的，这里如实按阶段推送，前端可在拿到 evaluation 时先渲染分数。
    """
    session = db.get(InterviewSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"面试会话 {session_id} 不存在")
    _guard_active(session)

    def event_stream():
        yield _sse("start", {"sessionId": session_id, "turnIndex": session.turn_index})
        try:
            current = _apply_answer(db, session, payload)
        except HTTPException as exc:
            yield _sse("error", {"status": exc.status_code, "detail": exc.detail})
            yield _sse("done", {"ok": False})
            return
        except Exception:  # noqa: BLE001 - 流内异常必须转成 error 事件
            logger.exception("SSE 评分失败：%s", session_id)
            yield _sse("error", {"status": 500, "detail": "评分失败，请稍后重试"})
            yield _sse("done", {"ok": False})
            return

        turn = current.turns[-1] if current.turns else None
        yield _sse(
            "evaluation",
            {
                "turn": (
                    InterviewTurnOut.model_validate(turn).model_dump(mode="json")
                    if turn
                    else None
                ),
                "turnIndex": current.turn_index,
                "status": current.status,
            },
        )
        yield _sse(
            "session",
            _to_out(current, _next_question(db, current)).model_dump(mode="json"),
        )
        if current.status in (STATUS_FINISHED, STATUS_ABORTED):
            yield _sse("report", build_report(db, current))
        yield _sse("done", {"ok": True})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
