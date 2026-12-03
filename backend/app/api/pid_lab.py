"""PID 调参台接口：场景列表、阶跃仿真与达标奖励。"""

from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, User
from app.schemas.pid_lab import (
    PidGainsOut,
    PidLabOut,
    PidMetricsOut,
    PidRangeOut,
    PidSampleOut,
    PidScenarioOut,
    PidSimulateIn,
    PidSimulateOut,
    PidThresholdsOut,
)
from app.services.pid_lab import (
    PID_SESSION_ID,
    PID_TUNE_ACTION,
    SCENARIOS,
    SCENARIOS_BY_ID,
    XP_PER_SCENARIO,
    PidMetrics,
    PidScenario,
    simulate,
)

router = APIRouter(prefix="/api/game/pidlab", tags=["pidlab"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _require_scenario(scenario_id: str) -> PidScenario:
    scenario = SCENARIOS_BY_ID.get(scenario_id)
    if scenario is None:
        raise HTTPException(status_code=404, detail=f"调参场景 {scenario_id} 不存在")
    return scenario


def _tune_logs(db: Session, user_id: str, scenario_id: str | None = None) -> list[ActionLog]:
    logs = list(
        db.scalars(
            select(ActionLog).where(
                ActionLog.user_id == user_id,
                ActionLog.action_type == PID_TUNE_ACTION,
            )
        )
    )
    if scenario_id is None:
        return logs
    return [log for log in logs if (log.payload or {}).get("scenarioId") == scenario_id]


def _progress(db: Session, user_id: str) -> dict[str, dict[str, int | bool]]:
    """从黑匣子推导每个场景的达标状态、最佳分数与尝试次数。"""
    progress: dict[str, dict[str, int | bool]] = {}
    for scenario in SCENARIOS:
        logs = _tune_logs(db, user_id, scenario.id)
        scores = [int((log.payload or {}).get("score", 0)) for log in logs]
        progress[scenario.id] = {
            "solved": any((log.payload or {}).get("passed") is True for log in logs),
            "best_score": max(scores, default=0),
            "attempts": len(logs),
        }
    return progress


def _range_out(value) -> PidRangeOut:
    return PidRangeOut(
        minimum=value.minimum, maximum=value.maximum, step=value.step, default=value.default
    )


def _scenario_out(scenario: PidScenario, progress: dict[str, int | bool]) -> PidScenarioOut:
    return PidScenarioOut(
        id=scenario.id,
        title=scenario.title,
        subtitle=scenario.subtitle,
        description=scenario.description,
        difficulty=scenario.difficulty,
        unit=scenario.unit,
        target=scenario.target,
        target_label=scenario.target_label,
        duration=scenario.duration,
        actuator_limit=scenario.actuator_limit,
        kp=_range_out(scenario.kp),
        ki=_range_out(scenario.ki),
        kd=_range_out(scenario.kd),
        thresholds=PidThresholdsOut(
            pass_line=scenario.pass_line,
            max_overshoot=scenario.max_overshoot,
            target_rise=scenario.target_rise,
            target_settle=scenario.target_settle,
            max_steady_error=scenario.max_steady_error,
        ),
        solved=bool(progress["solved"]),
        best_score=int(progress["best_score"]),
        attempts=int(progress["attempts"]),
    )


def _metrics_out(metrics: PidMetrics) -> PidMetricsOut:
    def rounded(value: float | None) -> float | None:
        return None if value is None else round(value, 3)

    return PidMetricsOut(
        overshoot=rounded(metrics.overshoot),
        rise_time=rounded(metrics.rise_time),
        settling_time=rounded(metrics.settling_time),
        steady_state_error=rounded(metrics.steady_state_error),
        saturation=rounded(metrics.saturation),
        final_value=rounded(metrics.final_value),
        peak=rounded(metrics.peak),
        stable=metrics.stable,
    )


@router.get("", response_model=PidLabOut)
def list_scenarios(
    user_id: str | None = Query(default=None, description="带用户时返回其调参进度"),
    db: Session = Depends(get_db),
) -> PidLabOut:
    if user_id is not None:
        _require_user(db, user_id)
    progress = _progress(db, user_id) if user_id else {}
    empty = {"solved": False, "best_score": 0, "attempts": 0}
    return PidLabOut(
        scenarios=[
            _scenario_out(scenario, progress.get(scenario.id, empty))
            for scenario in SCENARIOS
        ],
        solved_count=sum(1 for item in progress.values() if item["solved"]),
        total=len(SCENARIOS),
        xp_per_scenario=XP_PER_SCENARIO,
    )


@router.post("/simulate", response_model=PidSimulateOut)
def run_simulation(payload: PidSimulateIn, db: Session = Depends(get_db)) -> PidSimulateOut:
    user = _require_user(db, payload.user_id) if payload.user_id else None
    scenario = _require_scenario(payload.scenario_id)

    disturbance: tuple[float, float] | None = None
    if payload.disturbance_magnitude:
        if payload.disturbance_time is None:
            raise HTTPException(status_code=422, detail="注入扰动时必须提供扰动时刻")
        if payload.disturbance_time > scenario.duration:
            raise HTTPException(
                status_code=422,
                detail=f"扰动时刻需在 0-{scenario.duration:.0f}s 之间",
            )
        disturbance = (payload.disturbance_time, payload.disturbance_magnitude)

    result = simulate(scenario, payload.kp, payload.ki, payload.kd, disturbance)

    best_score = result.score
    attempts = 0
    first_pass = False
    xp_awarded = 0

    if user is not None:
        logs = _tune_logs(db, user.id, scenario.id)
        was_solved = any((log.payload or {}).get("passed") is True for log in logs)
        previous_best = max(
            (int((log.payload or {}).get("score", 0)) for log in logs), default=0
        )
        first_pass = result.passed and not was_solved
        xp_awarded = XP_PER_SCENARIO if first_pass else 0
        if xp_awarded:
            user.xp += xp_awarded
        best_score = max(previous_best, result.score)
        db.add(
            ActionLog(
                id=f"log_{uuid4().hex[:10]}",
                user_id=user.id,
                session_id=PID_SESSION_ID,
                action_type=PID_TUNE_ACTION,
                payload={
                    "scenarioId": scenario.id,
                    "kp": payload.kp,
                    "ki": payload.ki,
                    "kd": payload.kd,
                    "score": result.score,
                    "passed": result.passed,
                    "xpAwarded": xp_awarded,
                },
            )
        )
        db.commit()
        attempts = len(_tune_logs(db, user.id, scenario.id))

    return PidSimulateOut(
        scenario_id=scenario.id,
        unit=scenario.unit,
        target=scenario.target,
        target_label=scenario.target_label,
        gains=PidGainsOut(kp=payload.kp, ki=payload.ki, kd=payload.kd),
        metrics=_metrics_out(result.metrics),
        samples=[
            PidSampleOut(t=sample.t, output=sample.output, control=sample.control)
            for sample in result.samples
        ],
        score=result.score,
        passed=result.passed,
        first_pass=first_pass,
        xp_awarded=xp_awarded,
        best_score=best_score,
        attempts=attempts,
        suggestions=list(result.suggestions),
        feedback=result.feedback,
    )
