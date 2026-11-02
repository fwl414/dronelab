"""WebUSB 连接台接口：连接流程配置、演练判分与达标奖励。"""

from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, User
from app.schemas.webusb_lab import (
    PreflightItemOut,
    TelemetryFieldOut,
    UsbStepOut,
    WebusbLabOut,
    WebusbValidateIn,
    WebusbValidateOut,
)
from app.services.webusb_lab import (
    NOTES,
    PASS_LINE,
    PREFLIGHT_ITEMS,
    STEPS,
    TELEMETRY,
    WEBUSB_ACTION,
    WEBUSB_SESSION_ID,
    XP_PER_DRILL,
    evaluate_drill,
)

router = APIRouter(prefix="/api/game/webusb", tags=["webusb"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _drill_logs(db: Session, user_id: str) -> list[ActionLog]:
    return list(
        db.scalars(
            select(ActionLog).where(
                ActionLog.user_id == user_id,
                ActionLog.action_type == WEBUSB_ACTION,
            )
        )
    )


def _progress(db: Session, user_id: str | None) -> dict[str, int | bool]:
    if user_id is None:
        return {"solved": False, "best_score": 0, "attempts": 0}
    logs = _drill_logs(db, user_id)
    scores = [int((log.payload or {}).get("score", 0)) for log in logs]
    return {
        "solved": any((log.payload or {}).get("passed") is True for log in logs),
        "best_score": max(scores, default=0),
        "attempts": len(logs),
    }


@router.get("", response_model=WebusbLabOut)
def get_drill(
    user_id: str | None = Query(default=None, description="带用户时返回其演练进度"),
    db: Session = Depends(get_db),
) -> WebusbLabOut:
    if user_id is not None:
        _require_user(db, user_id)
    progress = _progress(db, user_id)
    return WebusbLabOut(
        steps=[
            UsbStepOut(id=step.id, title=step.title, detail=step.detail, snippet=step.snippet)
            for step in STEPS
        ],
        preflight=[
            PreflightItemOut(id=item.id, label=item.label, detail=item.detail)
            for item in PREFLIGHT_ITEMS
        ],
        telemetry=[
            TelemetryFieldOut(label=field.label, value=field.value, unit=field.unit)
            for field in TELEMETRY
        ],
        notes=list(NOTES),
        pass_line=PASS_LINE,
        xp_per_drill=XP_PER_DRILL,
        solved=bool(progress["solved"]),
        best_score=int(progress["best_score"]),
        attempts=int(progress["attempts"]),
    )


@router.post("/validate", response_model=WebusbValidateOut)
def validate_drill(
    payload: WebusbValidateIn, db: Session = Depends(get_db)
) -> WebusbValidateOut:
    user = _require_user(db, payload.user_id) if payload.user_id else None
    result = evaluate_drill(
        payload.mode, payload.steps, payload.preflight, payload.heartbeat
    )

    best_score = result.score
    attempts = 0
    first_pass = False
    xp_awarded = 0

    if user is not None:
        logs = _drill_logs(db, user.id)
        was_solved = any((log.payload or {}).get("passed") is True for log in logs)
        previous_best = max(
            (int((log.payload or {}).get("score", 0)) for log in logs), default=0
        )
        first_pass = result.passed and not was_solved
        xp_awarded = XP_PER_DRILL if first_pass else 0
        if xp_awarded:
            user.xp += xp_awarded
        best_score = max(previous_best, result.score)
        db.add(
            ActionLog(
                id=f"log_{uuid4().hex[:10]}",
                user_id=user.id,
                session_id=WEBUSB_SESSION_ID,
                action_type=WEBUSB_ACTION,
                payload={
                    "mode": payload.mode,
                    "deviceLabel": payload.device_label,
                    "score": result.score,
                    "passed": result.passed,
                    "stepCount": len(payload.steps),
                    "preflightCount": len(payload.preflight),
                    "heartbeat": result.heartbeat,
                    "xpAwarded": xp_awarded,
                },
            )
        )
        db.commit()
        attempts = len(_drill_logs(db, user.id))

    return WebusbValidateOut(
        score=result.score,
        passed=result.passed,
        first_pass=first_pass,
        xp_awarded=xp_awarded,
        best_score=best_score,
        attempts=attempts,
        mode=payload.mode,
        device_label=payload.device_label,
        heartbeat=result.heartbeat,
        missing_steps=list(result.missing_steps),
        out_of_order=list(result.out_of_order),
        missing_preflight=list(result.missing_preflight),
        invalid_steps=list(result.invalid_steps),
        invalid_preflight=list(result.invalid_preflight),
        suggestions=list(result.suggestions),
        feedback=result.feedback,
    )
