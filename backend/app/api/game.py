"""接线沙盘接口：任务列表与单对引脚判卷（设计文档 5.2）。"""

from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, User
from app.schemas.wiring import (
    WiringPortOut,
    WiringTaskOut,
    WiringValidateIn,
    WiringValidateOut,
)
from app.services.wiring import (
    PAIR_XP,
    TASKS,
    TASK_BONUS_XP,
    WIRING_ACTION_TYPE,
    WIRING_SESSION_ID,
    WiringPort,
    WiringTask,
    get_task,
    judge,
    normalize_pair,
)

router = APIRouter(prefix="/api/game", tags=["game"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _correct_pairs(db: Session, user_id: str, task: WiringTask) -> set[frozenset[str]]:
    """从黑匣子里还原该用户在本题上已接对的对子，重复提交不重复加分。"""
    logs = db.scalars(
        select(ActionLog).where(
            ActionLog.user_id == user_id,
            ActionLog.action_type == WIRING_ACTION_TYPE,
        )
    ).all()

    pairs: set[frozenset[str]] = set()
    for log in logs:
        payload = log.payload or {}
        if payload.get("taskId") != task.id or payload.get("correct") is not True:
            continue
        start, end = payload.get("startPort"), payload.get("endPort")
        if not start or not end:
            continue
        pair = normalize_pair((start, end))
        if pair in task.correct_pairs:
            pairs.add(pair)
    return pairs


def _pair_list(task: WiringTask, pairs: set[frozenset[str]]) -> list[list[str]]:
    """按引脚顺序输出，保证前端重绘时线条顺序稳定。"""
    order = {
        port.id: index for index, port in enumerate(task.left_ports + task.right_ports)
    }
    return sorted(
        [sorted(pair, key=lambda port_id: order.get(port_id, 999)) for pair in pairs],
        key=lambda pair: min(order.get(port_id, 999) for port_id in pair),
    )


def _port_out(port: WiringPort) -> WiringPortOut:
    return WiringPortOut(id=port.id, label=port.label, x=port.x, y=port.y)


def _to_out(task: WiringTask, pairs: set[frozenset[str]]) -> WiringTaskOut:
    return WiringTaskOut(
        id=task.id,
        title=task.title,
        scenario=task.scenario,
        hint=task.hint,
        left_label=task.left_label,
        right_label=task.right_label,
        left_ports=[_port_out(port) for port in task.left_ports],
        right_ports=[_port_out(port) for port in task.right_ports],
        floating_ports=[_port_out(port) for port in task.floating_ports],
        connected_pairs=_pair_list(task, pairs),
        completed=pairs == task.correct_pairs,
        total_pairs=len(task.correct_pairs),
    )


@router.get("/wiring/tasks", response_model=list[WiringTaskOut])
def list_wiring_tasks(
    user_id: str | None = Query(default=None, description="带用户时返回其已接对的对子"),
    db: Session = Depends(get_db),
) -> list[WiringTaskOut]:
    if user_id is not None:
        _require_user(db, user_id)

    result: list[WiringTaskOut] = []
    for task in TASKS.values():
        pairs = _correct_pairs(db, user_id, task) if user_id else set()
        result.append(_to_out(task, pairs))
    return result


@router.post("/validate-wiring", response_model=WiringValidateOut)
def validate_wiring(
    payload: WiringValidateIn,
    db: Session = Depends(get_db),
) -> WiringValidateOut:
    task = get_task(payload.task_id)
    if task is None:
        raise HTTPException(status_code=404, detail=f"接线任务 {payload.task_id} 不存在")

    known = task.known_port_ids()
    for port_id in (payload.start_port, payload.end_port):
        if port_id not in known:
            raise HTTPException(status_code=422, detail=f"引脚 {port_id} 不属于本题")
    if payload.start_port == payload.end_port:
        raise HTTPException(status_code=422, detail="不能把同一个引脚接到自己")

    user = _require_user(db, payload.user_id) if payload.user_id else None
    previous = _correct_pairs(db, user.id, task) if user else set()

    pair = normalize_pair((payload.start_port, payload.end_port))
    used_ports = {port_id for connected in previous for port_id in connected}
    # 已接对的引脚不能再接到第三端，否则会在同一网络上形成短路
    if pair not in previous and used_ports.intersection(pair):
        correct, feedback = (
            False,
            "其中一个引脚已经接入其他连线，再连会形成短路，请先核对已连接清单。",
        )
    else:
        correct, feedback = judge(task, payload.start_port, payload.end_port)

    connected = set(previous)
    xp_awarded = 0
    newly_connected = correct and pair not in previous
    if newly_connected:
        connected.add(pair)

    task_completed = connected == task.correct_pairs
    # 匿名试玩只判卷不计分；登录用户首次接对才加分
    if user is not None and newly_connected:
        xp_awarded = PAIR_XP
        # 本次刚好接完最后一对时给通关奖励
        if task_completed:
            xp_awarded += TASK_BONUS_XP
            feedback = f"{feedback}本关引脚全部接对，额外 +{TASK_BONUS_XP} XP。"

    if user is not None:
        if xp_awarded:
            user.xp += xp_awarded
        db.add(
            ActionLog(
                id=f"log_{uuid4().hex[:10]}",
                user_id=user.id,
                session_id=WIRING_SESSION_ID,
                action_type=WIRING_ACTION_TYPE,
                payload={
                    "taskId": task.id,
                    "startPort": payload.start_port,
                    "endPort": payload.end_port,
                    "correct": correct,
                    "xpAwarded": xp_awarded,
                },
            )
        )
        db.commit()

    return WiringValidateOut(
        task_id=task.id,
        correct=correct,
        feedback=feedback,
        xp_awarded=xp_awarded,
        task_completed=task_completed,
        connected_pairs=_pair_list(task, connected),
        total_pairs=len(task.correct_pairs),
    )
