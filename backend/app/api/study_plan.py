"""AeroMind 学习计划：静态路线 + 按用户保存的勾选进度。"""

from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, StudyPlanProgress, User
from app.schemas.study_plan import (
    StudyBasicOut,
    StudyDayOut,
    StudyMaterialOut,
    StudyPlanOut,
    StudyTaskOut,
    StudyTaskToggleIn,
    StudyTaskToggleOut,
    StudyWeekOut,
)
from app.services.study_plan import (
    PLAN_TASK_IDS,
    PLAN_TASK_TOTAL,
    XP_PER_TASK,
    build_plan,
)

STUDY_ACTION_TYPE = "STUDY_PLAN_TOGGLE"
STUDY_SESSION_ID = "s_study_plan"

router = APIRouter(prefix="/api/study-plan", tags=["study-plan"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _completed_ids(db: Session, user_id: str) -> set[str]:
    progress = db.get(StudyPlanProgress, user_id)
    if progress is None:
        return set()
    # 计划文案可能改版，已下线任务 id 在读取时过滤掉，避免统计失真
    return set(progress.completed or []) & PLAN_TASK_IDS


@router.get("", response_model=StudyPlanOut)
def get_plan(
    user_id: str | None = Query(default=None, description="传入后返回该用户的完成状态"),
    db: Session = Depends(get_db),
) -> StudyPlanOut:
    completed: set[str] = set()
    if user_id:
        _require_user(db, user_id)
        completed = _completed_ids(db, user_id)

    plan = build_plan(completed)
    return StudyPlanOut(
        title=plan["title"],
        subtitle=plan["subtitle"],
        total_weeks=plan["totalWeeks"],
        xp_per_task=plan["xpPerTask"],
        completed=plan["completed"],
        total=plan["total"],
        percent=plan["percent"],
        weeks=[
            StudyWeekOut(
                week=week["week"],
                title=week["title"],
                deliverable=week["deliverable"],
                note=week["note"],
                tasks=[StudyTaskOut(**task) for task in week["tasks"]],
                completed=week["completed"],
                total=week["total"],
                done=week["done"],
            )
            for week in plan["weeks"]
        ],
        daily=[StudyDayOut(**item) for item in plan["daily"]],
        daily_terms=plan["dailyTerms"],
        basics=[StudyBasicOut(**item) for item in plan["basics"]],
        materials=[StudyMaterialOut(**item) for item in plan["materials"]],
        boundaries=plan["boundaries"],
        deferred=plan["deferred"],
    )


@router.post("/tasks", response_model=StudyTaskToggleOut)
def toggle_task(payload: StudyTaskToggleIn, db: Session = Depends(get_db)) -> StudyTaskToggleOut:
    """勾选 / 取消一个任务。首次完成才加 XP，重复勾选不重复加分。"""
    user = _require_user(db, payload.user_id)
    if payload.task_id not in PLAN_TASK_IDS:
        raise HTTPException(status_code=422, detail=f"任务 {payload.task_id} 不存在")

    progress = db.get(StudyPlanProgress, payload.user_id)
    if progress is None:
        progress = StudyPlanProgress(user_id=user.id, completed=[], awarded=[])
        db.add(progress)

    current = set(progress.completed or []) & PLAN_TASK_IDS
    awarded = set(progress.awarded or []) & PLAN_TASK_IDS
    was_done = payload.task_id in current
    if payload.completed:
        current.add(payload.task_id)
    else:
        current.discard(payload.task_id)

    # 每个任务只加分一次：awarded 记录历史，取消勾选也不清除，避免反复勾选刷分
    xp_awarded = (
        XP_PER_TASK
        if payload.completed and not was_done and payload.task_id not in awarded
        else 0
    )
    if xp_awarded:
        user.xp += xp_awarded
        awarded.add(payload.task_id)

    progress.completed = sorted(current)
    progress.awarded = sorted(awarded)
    db.add(
        ActionLog(
            id=f"log_{uuid4().hex[:10]}",
            user_id=user.id,
            session_id=STUDY_SESSION_ID,
            action_type=STUDY_ACTION_TYPE,
            payload={
                "taskId": payload.task_id,
                "completed": payload.completed,
                "xpAwarded": xp_awarded,
            },
        )
    )
    db.commit()
    db.refresh(user)

    done_count = len(current)
    return StudyTaskToggleOut(
        task_id=payload.task_id,
        completed=payload.completed,
        completed_count=done_count,
        total=PLAN_TASK_TOTAL,
        percent=round(done_count / PLAN_TASK_TOTAL * 100, 1) if PLAN_TASK_TOTAL else 0.0,
        xp_awarded=xp_awarded,
        user_xp=user.xp,
    )
