"""航线沙盘接口：场景列表、航线校验与达标奖励。"""

from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, User
from app.schemas.mission import (
    MissionOverviewOut,
    MissionPoiOut,
    MissionPointOut,
    MissionScenarioOut,
    MissionValidateIn,
    MissionValidateOut,
    MissionViolationOut,
    MissionZoneOut,
)
from app.services.mission import (
    MAX_WAYPOINTS,
    MISSION_ACTION,
    MISSION_SESSION_ID,
    SCENARIOS,
    SCENARIOS_BY_ID,
    XP_PER_SCENARIO,
    MissionScenario,
    Point,
    validate_route,
)

router = APIRouter(prefix="/api/game/mission", tags=["mission"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _require_scenario(scenario_id: str) -> MissionScenario:
    scenario = SCENARIOS_BY_ID.get(scenario_id)
    if scenario is None:
        raise HTTPException(status_code=404, detail=f"航线场景 {scenario_id} 不存在")
    return scenario


def _mission_logs(
    db: Session, user_id: str, scenario_id: str | None = None
) -> list[ActionLog]:
    logs = list(
        db.scalars(
            select(ActionLog).where(
                ActionLog.user_id == user_id,
                ActionLog.action_type == MISSION_ACTION,
            )
        )
    )
    if scenario_id is None:
        return logs
    return [
        log
        for log in logs
        if (log.payload or {}).get("scenarioId") == scenario_id
    ]


def _progress(db: Session, user_id: str) -> dict[str, dict[str, int | bool]]:
    """从黑匣子推导每个场景的达标状态、最佳分数与尝试次数。"""
    progress: dict[str, dict[str, int | bool]] = {}
    for scenario in SCENARIOS:
        logs = _mission_logs(db, user_id, scenario.id)
        scores = [int((log.payload or {}).get("score", 0)) for log in logs]
        progress[scenario.id] = {
            "solved": any((log.payload or {}).get("passed") is True for log in logs),
            "best_score": max(scores, default=0),
            "attempts": len(logs),
        }
    return progress


def _scenario_out(
    scenario: MissionScenario, progress: dict[str, int | bool]
) -> MissionScenarioOut:
    return MissionScenarioOut(
        id=scenario.id,
        title=scenario.title,
        subtitle=scenario.subtitle,
        description=scenario.description,
        difficulty=scenario.difficulty,
        width=scenario.width,
        height=scenario.height,
        home=MissionPointOut(x=scenario.home.x, y=scenario.home.y),
        poi_radius=scenario.poi_radius,
        return_radius=scenario.return_radius,
        max_range=scenario.max_range,
        pass_line=scenario.pass_line,
        pois=[
            MissionPoiOut(
                id=poi.id,
                name=poi.name,
                x=poi.x,
                y=poi.y,
                hint=poi.hint,
            )
            for poi in scenario.pois
        ],
        no_fly_zones=[
            MissionZoneOut(
                id=zone.id,
                label=zone.label,
                x=zone.x,
                y=zone.y,
                width=zone.width,
                height=zone.height,
            )
            for zone in scenario.no_fly_zones
        ],
        solved=bool(progress["solved"]),
        best_score=int(progress["best_score"]),
        attempts=int(progress["attempts"]),
    )


@router.get("", response_model=MissionOverviewOut)
def list_scenarios(
    user_id: str | None = Query(default=None, description="带用户时返回其航线进度"),
    db: Session = Depends(get_db),
) -> MissionOverviewOut:
    if user_id is not None:
        _require_user(db, user_id)
    progress = _progress(db, user_id) if user_id else {}
    empty = {"solved": False, "best_score": 0, "attempts": 0}
    return MissionOverviewOut(
        scenarios=[
            _scenario_out(scenario, progress.get(scenario.id, empty))
            for scenario in SCENARIOS
        ],
        solved_count=sum(1 for item in progress.values() if item["solved"]),
        total=len(SCENARIOS),
        xp_per_scenario=XP_PER_SCENARIO,
        max_waypoints=MAX_WAYPOINTS,
    )


@router.post("/validate", response_model=MissionValidateOut)
def validate_mission(
    payload: MissionValidateIn, db: Session = Depends(get_db)
) -> MissionValidateOut:
    user = _require_user(db, payload.user_id) if payload.user_id else None
    scenario = _require_scenario(payload.scenario_id)
    waypoints = [Point(point.x, point.y) for point in payload.waypoints]
    result = validate_route(scenario, waypoints)

    best_score = result.score
    attempts = 0
    first_pass = False
    xp_awarded = 0

    if user is not None:
        logs = _mission_logs(db, user.id, scenario.id)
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
                session_id=MISSION_SESSION_ID,
                action_type=MISSION_ACTION,
                payload={
                    "scenarioId": scenario.id,
                    "score": result.score,
                    "passed": result.passed,
                    "pathLength": result.path_length,
                    "waypointCount": len(waypoints),
                    "visitedCount": len(result.visited_poi_ids),
                    "violationCount": len(result.violations),
                    "xpAwarded": xp_awarded,
                },
            )
        )
        db.commit()
        attempts = len(_mission_logs(db, user.id, scenario.id))

    return MissionValidateOut(
        scenario_id=scenario.id,
        path_length=result.path_length,
        visited_pois=list(result.visited_poi_ids),
        missing_pois=list(result.missing_poi_ids),
        violations=[
            MissionViolationOut(
                code=violation.code,
                message=violation.message,
                segment_index=violation.segment_index,
                poi_id=violation.poi_id,
            )
            for violation in result.violations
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
