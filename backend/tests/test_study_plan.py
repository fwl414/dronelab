"""AeroMind 学习计划：路线快照与按用户的勾选进度。"""

import pytest
from sqlalchemy import select

from app.models import ActionLog, User
from app.services.study_plan import PLAN_DAILY, PLAN_TASK_IDS, PLAN_WEEKS, build_plan


def test_plan_structure_covers_ten_weeks():
    plan = build_plan(set())

    assert plan["totalWeeks"] == 10
    assert len(plan["weeks"]) == 10
    assert [week["week"] for week in plan["weeks"]] == list(range(1, 11))
    assert plan["completed"] == 0
    assert plan["total"] == len(PLAN_TASK_IDS)
    assert plan["percent"] == 0.0
    # 每周都要有目标、实践、验收，且交付物非空
    for week in plan["weeks"]:
        kinds = {task["kind"] for task in week["tasks"]}
        assert kinds == {"GOAL", "PRACTICE", "ACCEPTANCE"}
        assert week["deliverable"]


def test_task_ids_are_unique_and_stable():
    ids = [task["id"] for week in PLAN_WEEKS for task in week.tasks()]
    ids += [item["id"] for item in PLAN_DAILY]

    assert len(ids) == len(set(ids))
    assert all(item.startswith(("w", "day-")) for item in ids)


def test_build_plan_marks_done_and_counts_week_progress():
    week1 = PLAN_WEEKS[0]
    first_two = [task["id"] for task in week1.tasks()][:2]

    plan = build_plan(set(first_two))

    assert plan["completed"] == 2
    assert plan["weeks"][0]["completed"] == 2
    assert plan["weeks"][0]["done"] is False
    assert [task["done"] for task in plan["weeks"][0]["tasks"]][:2] == [True, True]


def test_plan_endpoint_returns_plan_without_user(client):
    response = client.get("/api/study-plan")

    assert response.status_code == 200
    data = response.json()
    assert data["total_weeks"] == 10
    assert data["completed"] == 0
    assert len(data["weeks"]) == 10
    assert len(data["daily"]) == 5
    assert data["materials"]
    assert data["boundaries"]


def test_plan_endpoint_rejects_unknown_user(client, seeded):
    response = client.get("/api/study-plan?user_id=u_missing")

    assert response.status_code == 404


def test_first_completion_awards_xp_once(client, seeded):
    payload = {"user_id": "u_1", "task_id": "w1-goal-1", "completed": True}

    first = client.post("/api/study-plan/tasks", json=payload)
    assert first.status_code == 200
    body = first.json()
    assert body["xp_awarded"] == 2
    assert body["user_xp"] == 2
    assert body["completed_count"] == 1

    # 重复勾选不再加分，进度也不重复累加
    again = client.post("/api/study-plan/tasks", json=payload).json()
    assert again["xp_awarded"] == 0
    assert again["user_xp"] == 2
    assert again["completed_count"] == 1


def test_unchecking_removes_task_without_deducting_xp(client, seeded):
    client.post(
        "/api/study-plan/tasks",
        json={"user_id": "u_1", "task_id": "w1-goal-1", "completed": True},
    )

    data = client.post(
        "/api/study-plan/tasks",
        json={"user_id": "u_1", "task_id": "w1-goal-1", "completed": False},
    ).json()

    assert data["completed"] is False
    assert data["completed_count"] == 0
    assert data["xp_awarded"] == 0
    # 取消勾选不扣分，避免刷分后回收造成 XP 抖动
    assert data["user_xp"] == 2


def test_rechecking_does_not_award_xp_again(client, seeded):
    """反复勾选 / 取消不能刷分：awarded 记录历史，一次任务只加一次。"""
    payload = {"user_id": "u_1", "task_id": "w1-goal-1", "completed": True}
    client.post("/api/study-plan/tasks", json=payload)
    client.post(
        "/api/study-plan/tasks",
        json={**payload, "completed": False},
    )

    again = client.post("/api/study-plan/tasks", json=payload).json()

    assert again["completed"] is True
    assert again["completed_count"] == 1
    assert again["xp_awarded"] == 0
    assert again["user_xp"] == 2


def test_progress_is_visible_in_plan_snapshot(client, seeded):
    client.post(
        "/api/study-plan/tasks",
        json={"user_id": "u_1", "task_id": "day-1", "completed": True},
    )

    data = client.get("/api/study-plan?user_id=u_1").json()

    assert data["completed"] == 1
    assert data["percent"] > 0
    assert data["daily"][0]["id"] == "day-1"
    assert data["daily"][0]["done"] is True
    assert data["weeks"][0]["done"] is False


def test_toggle_is_logged_for_review(client, seeded):
    client.post(
        "/api/study-plan/tasks",
        json={"user_id": "u_1", "task_id": "w2-practice-1", "completed": True},
    )

    log = seeded.scalars(
        select(ActionLog).where(ActionLog.action_type == "STUDY_PLAN_TOGGLE")
    ).one()
    assert log.session_id == "s_study_plan"
    assert log.payload["taskId"] == "w2-practice-1"
    assert log.payload["completed"] is True
    assert log.payload["xpAwarded"] == 2


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        ({"user_id": "u_1", "task_id": "nope", "completed": True}, 422),
        ({"user_id": "u_missing", "task_id": "w1-goal-1", "completed": True}, 404),
    ],
)
def test_toggle_rejects_invalid_task_or_user(client, seeded, payload, status):
    response = client.post("/api/study-plan/tasks", json=payload)

    assert response.status_code == status


def test_progress_ignores_removed_task_ids(client, seeded):
    """计划改版下线任务后，旧进度不应继续计入统计。"""
    from app.models import StudyPlanProgress

    seeded.add(StudyPlanProgress(user_id="u_1", completed=["w1-goal-1", "legacy-task"]))
    seeded.commit()

    data = client.get("/api/study-plan?user_id=u_1").json()

    assert data["completed"] == 1
    assert data["weeks"][0]["tasks"][0]["done"] is True


def test_toggle_requires_existing_user_record(client, db):
    db.add(User(id="u_2", username="other", xp=0))
    db.commit()

    data = client.post(
        "/api/study-plan/tasks",
        json={"user_id": "u_2", "task_id": "w1-accept-1", "completed": True},
    ).json()

    assert data["user_xp"] == 2
    assert data["completed_count"] == 1
