"""疑难解析（Bug Catcher）接口：检查项回显与根因判卷。"""

from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, User
from app.schemas.bugcatcher import (
    BugCauseOut,
    BugcatcherOut,
    BugCheckIn,
    BugCheckOut,
    BugCheckResultOut,
    BugDiagnoseIn,
    BugDiagnoseOut,
    BugScenarioOut,
)
from app.services.bugcatcher import (
    BUG_CHECK_ACTION,
    BUG_DIAGNOSE_ACTION,
    BUG_SESSION_ID,
    SCENARIOS,
    SCENARIOS_BY_ID,
    XP_PER_SCENARIO,
    BugScenario,
    get_check,
    get_cause,
    get_scenario,
    is_correct,
)

router = APIRouter(prefix="/api/game/bugcatcher", tags=["bugcatcher"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _require_scenario(scenario_id: str) -> BugScenario:
    scenario = get_scenario(scenario_id)
    if scenario is None:
        raise HTTPException(status_code=404, detail=f"故障场景 {scenario_id} 不存在")
    return scenario


def _diagnose_logs(db: Session, user_id: str, scenario_id: str | None = None) -> list[ActionLog]:
    logs = list(
        db.scalars(
            select(ActionLog).where(
                ActionLog.user_id == user_id,
                ActionLog.action_type == BUG_DIAGNOSE_ACTION,
            )
        )
    )
    if scenario_id is None:
        return logs
    return [log for log in logs if (log.payload or {}).get("scenarioId") == scenario_id]


def _solved_ids(db: Session, user_id: str) -> set[str]:
    """已解决的场景由黑匣子里的 successful 判定还原，重复提交不重复发奖。"""
    return {
        scenario_id
        for scenario_id in SCENARIOS_BY_ID
        if any(
            (log.payload or {}).get("scenarioId") == scenario_id
            and (log.payload or {}).get("correct") is True
            for log in _diagnose_logs(db, user_id)
        )
    }


def _scenario_out(scenario: BugScenario, solved: bool) -> BugScenarioOut:
    return BugScenarioOut(
        id=scenario.id,
        title=scenario.title,
        category=scenario.category,
        category_label=scenario.category_label,
        difficulty=scenario.difficulty,
        symptom=scenario.symptom,
        hint=scenario.hint,
        checks=[BugCheckOut(id=check.id, label=check.label) for check in scenario.checks],
        causes=[BugCauseOut(id=cause.id, label=cause.label) for cause in scenario.causes],
        solved=solved,
    )


@router.get("", response_model=BugcatcherOut)
def list_scenarios(
    user_id: str | None = Query(default=None, description="带用户时返回其已解决状态"),
    db: Session = Depends(get_db),
) -> BugcatcherOut:
    if user_id is not None:
        _require_user(db, user_id)
    solved = _solved_ids(db, user_id) if user_id else set()
    return BugcatcherOut(
        scenarios=[_scenario_out(scenario, scenario.id in solved) for scenario in SCENARIOS],
        solved_count=len(solved),
        total=len(SCENARIOS),
        xp_per_scenario=XP_PER_SCENARIO,
    )


@router.post("/check", response_model=BugCheckResultOut)
def run_bug_check(payload: BugCheckIn, db: Session = Depends(get_db)) -> BugCheckResultOut:
    user = _require_user(db, payload.user_id) if payload.user_id else None
    scenario = _require_scenario(payload.scenario_id)
    check = get_check(scenario, payload.check_id)
    if check is None:
        raise HTTPException(
            status_code=404, detail=f"场景 {scenario.id} 没有检查项 {payload.check_id}"
        )

    if user is not None:
        db.add(
            ActionLog(
                id=f"log_{uuid4().hex[:10]}",
                user_id=user.id,
                session_id=BUG_SESSION_ID,
                action_type=BUG_CHECK_ACTION,
                payload={
                    "scenarioId": scenario.id,
                    "checkId": check.id,
                    "clue": check.clue,
                },
            )
        )
        db.commit()

    return BugCheckResultOut(
        scenario_id=scenario.id,
        check_id=check.id,
        label=check.label,
        output=check.output,
        clue=check.clue,
    )


@router.post("/diagnose", response_model=BugDiagnoseOut)
def submit_diagnosis(
    payload: BugDiagnoseIn, db: Session = Depends(get_db)
) -> BugDiagnoseOut:
    user = _require_user(db, payload.user_id)
    scenario = _require_scenario(payload.scenario_id)
    cause = get_cause(scenario, payload.cause_id)
    if cause is None:
        raise HTTPException(
            status_code=422, detail=f"根因 {payload.cause_id} 不属于场景 {scenario.id}"
        )

    was_solved = scenario.id in _solved_ids(db, user.id)
    correct = is_correct(scenario, payload.cause_id)
    first_solved = correct and not was_solved
    xp_awarded = XP_PER_SCENARIO if first_solved else 0

    if xp_awarded:
        user.xp += xp_awarded

    db.add(
        ActionLog(
            id=f"log_{uuid4().hex[:10]}",
            user_id=user.id,
            session_id=BUG_SESSION_ID,
            action_type=BUG_DIAGNOSE_ACTION,
            payload={
                "scenarioId": scenario.id,
                "causeId": payload.cause_id,
                "correct": correct,
                "xpAwarded": xp_awarded,
            },
        )
    )
    db.commit()

    attempts = len(_diagnose_logs(db, user.id, scenario.id))
    answer = get_cause(scenario, scenario.answer_cause_id)
    return BugDiagnoseOut(
        scenario_id=scenario.id,
        cause_id=payload.cause_id,
        correct=correct,
        answer_cause_id=scenario.answer_cause_id,
        answer_label=answer.label if answer else scenario.answer_cause_id,
        # 判定错误时不提前泄露解析，保留再次排查的空间
        explanation=scenario.explanation if correct else "",
        fix=scenario.fix if correct else "",
        xp_awarded=xp_awarded,
        first_solved=first_solved,
        solved=was_solved or correct,
        attempts=attempts,
    )
