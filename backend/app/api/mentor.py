"""AI 导师接口：知识库检索 + 可选大模型作答（普通 / SSE 流式）。"""

import json
import logging
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.llm import LLMClient
from app.models import ActionLog, User
from app.schemas.mentor import (
    MentorAskIn,
    MentorAskOut,
    MentorCitationOut,
    MentorInfoOut,
)
from app.services.mentor import (
    MENTOR_ACTION_TYPE,
    MENTOR_SESSION_ID,
    answer_question,
    stream_answer,
    suggestions,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/ai/mentor", tags=["mentor"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _log_ask(db: Session, user: User, question: str, result: dict) -> None:
    """记录导师提问：普通与流式接口共用同一份日志口径。"""
    db.add(
        ActionLog(
            id=f"log_{uuid4().hex[:10]}",
            user_id=user.id,
            session_id=MENTOR_SESSION_ID,
            action_type=MENTOR_ACTION_TYPE,
            payload={
                "question": question,
                "mode": result["mode"],
                "citationNodeIds": [item["node_id"] for item in result["citations"]],
                "lowEvidence": result["low_evidence"],
            },
        )
    )
    db.commit()


def _sse(event: str, data: dict) -> str:
    payload = json.dumps(jsonable_encoder(data), ensure_ascii=False)
    return f"event: {event}\ndata: {payload}\n\n"


@router.get("", response_model=MentorInfoOut)
def get_mentor_info(db: Session = Depends(get_db)) -> MentorInfoOut:
    return MentorInfoOut(
        suggestions=suggestions(db),
        llm_enabled=LLMClient().enabled,
    )


@router.post("/ask", response_model=MentorAskOut)
def ask_mentor(payload: MentorAskIn, db: Session = Depends(get_db)) -> MentorAskOut:
    user = _require_user(db, payload.user_id) if payload.user_id else None
    question = payload.question.strip()
    if len(question) < 2:
        raise HTTPException(status_code=422, detail="问题至少需要 2 个字符")

    result = answer_question(db, question)

    if user is not None:
        _log_ask(db, user, question, result)

    return MentorAskOut(
        question=question,
        answer=result["answer"],
        mode=result["mode"],
        citations=[MentorCitationOut(**item) for item in result["citations"]],
        low_evidence=result["low_evidence"],
        suggestions=result["suggestions"],
        llm_enabled=result["llm_enabled"],
        troubleshooting=result.get("troubleshooting"),
    )


@router.post("/ask/stream")
def ask_mentor_stream(payload: MentorAskIn, db: Session = Depends(get_db)) -> StreamingResponse:
    """SSE 流式作答：meta → delta（可多帧）→ done；错误用 error 事件收尾。

    模型未配置或调用失败时仍会把知识库摘录切块推流，前端不会空等。
    """
    user = _require_user(db, payload.user_id) if payload.user_id else None
    question = payload.question.strip()
    if len(question) < 2:
        raise HTTPException(status_code=422, detail="问题至少需要 2 个字符")

    def event_stream():
        final: dict | None = None
        try:
            for event, data in stream_answer(db, question):
                if event == "done":
                    final = data
                yield _sse(event, data)
        except Exception:  # noqa: BLE001 - 流内异常必须转成 error 事件
            logger.exception("AI 导师流式作答失败")
            yield _sse("error", {"detail": "导师暂时无法作答，请稍后重试"})
            yield _sse("done", {"ok": False})
            return
        if user is not None and final is not None:
            _log_ask(db, user, question, final)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
