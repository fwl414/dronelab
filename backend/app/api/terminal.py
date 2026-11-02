"""Mock 终端接口：命令回显 + 任务完成记账（设计文档「协议与软件」主线）。"""

from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, User
from app.schemas.terminal import (
    TerminalRunIn,
    TerminalRunOut,
    TerminalStatusOut,
    TerminalTaskOut,
)
from app.services.terminal import (
    ALL_TASKS_BONUS_XP,
    CWD,
    HOSTNAME,
    INTRO,
    TASKS,
    TASKS_BY_ID,
    TASK_XP,
    TERMINAL_ACTION_TYPE,
    TERMINAL_SESSION_ID,
    USERNAME,
    run_command,
    solved_tasks,
)

router = APIRouter(prefix="/api/game/terminal", tags=["terminal"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _solved_task_ids(db: Session, user_id: str) -> set[str]:
    """按黑匣子还原任务完成情况；同一任务只记一次。"""
    logs = db.scalars(
        select(ActionLog).where(
            ActionLog.user_id == user_id,
            ActionLog.action_type == TERMINAL_ACTION_TYPE,
        )
    ).all()
    solved: set[str] = set()
    for log in logs:
        solved.update((log.payload or {}).get("solvedTaskIds") or [])
    return {task_id for task_id in solved if task_id in TASKS_BY_ID}


def _status(solved: set[str]) -> TerminalStatusOut:
    return TerminalStatusOut(
        hostname=HOSTNAME,
        user=USERNAME,
        cwd=CWD,
        intro=INTRO,
        tasks=[
            TerminalTaskOut(id=task.id, title=task.title, hint=task.hint, solved=task.id in solved)
            for task in TASKS
        ],
        completed=len(solved),
        total_tasks=len(TASKS),
    )


@router.get("", response_model=TerminalStatusOut)
def get_terminal_status(
    user_id: str | None = Query(default=None, description="带用户时返回其任务完成状态"),
    db: Session = Depends(get_db),
) -> TerminalStatusOut:
    if user_id is not None:
        _require_user(db, user_id)
    return _status(_solved_task_ids(db, user_id) if user_id else set())


@router.post("/run", response_model=TerminalRunOut)
def run_terminal_command(
    payload: TerminalRunIn,
    db: Session = Depends(get_db),
) -> TerminalRunOut:
    # 先查用户，避免无效用户白白消耗命令解析
    user = _require_user(db, payload.user_id) if payload.user_id else None
    command = payload.command.strip()
    if not command:
        raise HTTPException(status_code=422, detail="命令不能为空")

    result = run_command(command)
    command_solved = solved_tasks(command)

    previous = _solved_task_ids(db, user.id) if user else set()
    solved = previous | set(command_solved)
    newly_solved = sorted(solved - previous, key=lambda task_id: list(TASKS_BY_ID).index(task_id))

    xp_awarded = 0
    bonus_awarded = False
    if user is not None:
        xp_awarded = TASK_XP * len(newly_solved)
        all_done = len(solved) == len(TASKS)
        if all_done and len(previous) < len(TASKS) and newly_solved:
            xp_awarded += ALL_TASKS_BONUS_XP
            bonus_awarded = True
        user.xp += xp_awarded

        db.add(
            ActionLog(
                id=f"log_{uuid4().hex[:10]}",
                user_id=user.id,
                session_id=TERMINAL_SESSION_ID,
                action_type=TERMINAL_ACTION_TYPE,
                payload={
                    "command": command,
                    "exitCode": result.exit_code,
                    "solvedTaskIds": sorted(solved),
                    "newlySolvedTaskIds": newly_solved,
                    "xpAwarded": xp_awarded,
                },
            )
        )
        db.commit()

    return TerminalRunOut(
        command=command,
        stdout=result.stdout,
        stderr=result.stderr,
        exit_code=result.exit_code,
        cwd=CWD,
        solved_task_ids=sorted(solved, key=lambda task_id: list(TASKS_BY_ID).index(task_id)),
        newly_solved_task_ids=newly_solved,
        xp_awarded=xp_awarded,
        bonus_awarded=bonus_awarded,
        completed=len(solved),
        total_tasks=len(TASKS),
    )
