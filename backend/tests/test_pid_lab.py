from math import isfinite

import pytest
from sqlalchemy import select

from app.models import ActionLog, User
from app.services.pid_lab import (
    SCENARIOS,
    SCENARIOS_BY_ID,
    XP_PER_SCENARIO,
    simulate,
)


def _default_gains(scenario_id: str) -> dict:
    scenario = SCENARIOS_BY_ID[scenario_id]
    return {
        "scenario_id": scenario.id,
        "kp": scenario.kp.default,
        "ki": scenario.ki.default,
        "kd": scenario.kd.default,
    }


def _reference_gains(scenario_id: str) -> dict:
    scenario = SCENARIOS_BY_ID[scenario_id]
    kp, ki, kd = scenario.reference_gains
    return {"scenario_id": scenario.id, "kp": kp, "ki": ki, "kd": kd}


def test_list_scenarios_exposes_ranges_and_thresholds_without_reference(client, seeded):
    response = client.get("/api/game/pidlab")

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == len(SCENARIOS) == 2
    assert data["solved_count"] == 0
    assert data["xp_per_scenario"] == XP_PER_SCENARIO
    assert {item["id"] for item in data["scenarios"]} == set(SCENARIOS_BY_ID)

    attitude = next(item for item in data["scenarios"] if item["id"] == "pid_attitude")
    assert attitude["solved"] is False
    assert attitude["attempts"] == 0
    assert attitude["best_score"] == 0
    assert attitude["kp"]["minimum"] == 0
    assert attitude["kd"]["default"] == 0.05
    assert attitude["thresholds"]["pass_line"] == 75
    # 参考解只留在服务端，不随列表下发
    assert "reference_gains" not in attitude
    assert "referenceGains" not in attitude


def test_reference_gains_simulate_to_passing_result_without_user(client, seeded):
    payload = _reference_gains("pid_attitude")
    response = client.post("/api/game/pidlab/simulate", json=payload)

    assert response.status_code == 200
    data = response.json()
    assert data["passed"] is True
    assert data["score"] == 100
    assert data["first_pass"] is False
    assert data["xp_awarded"] == 0
    assert data["attempts"] == 0
    assert data["metrics"]["stable"] is True
    assert data["metrics"]["rise_time"] is not None
    assert data["metrics"]["settling_time"] <= 2.2
    assert data["metrics"]["overshoot"] <= 12
    assert data["metrics"]["steady_state_error"] <= 1.5
    # 曲线为下采样后的采样点，且最后一帧覆盖整个时长
    assert 2 <= len(data["samples"]) <= 121
    assert data["samples"][0]["t"] == 0
    assert data["samples"][-1]["t"] == 6
    assert all("output" in point and "control" in point for point in data["samples"])
    assert data["suggestions"]
    assert list(seeded.scalars(select(ActionLog))) == []


def test_default_gains_are_not_passing_and_give_advice(client, seeded):
    response = client.post(
        "/api/game/pidlab/simulate", json=_default_gains("pid_attitude")
    )

    assert response.status_code == 200
    data = response.json()
    assert data["passed"] is False
    assert data["score"] < 75
    assert data["xp_awarded"] == 0
    assert any("上升时间" in suggestion for suggestion in data["suggestions"])
    assert any("收敛时间" in suggestion for suggestion in data["suggestions"])


def test_altitude_without_gains_drifts_and_is_marked_unstable(client, seeded):
    response = client.post(
        "/api/game/pidlab/simulate",
        json={"scenario_id": "pid_altitude", "kp": 0, "ki": 0, "kd": 0},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["metrics"]["stable"] is False
    assert data["score"] == 0
    assert data["passed"] is False
    assert data["metrics"]["final_value"] < 0
    assert "发散" in data["suggestions"][0]


def test_passing_tune_awards_xp_once_and_records_log(client, seeded):
    payload = {**_reference_gains("pid_altitude"), "user_id": "u_1"}

    first = client.post("/api/game/pidlab/simulate", json=payload).json()
    assert first["passed"] is True
    assert first["first_pass"] is True
    assert first["xp_awarded"] == XP_PER_SCENARIO
    assert first["attempts"] == 1
    assert first["best_score"] == 100
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO

    logs = list(
        seeded.scalars(select(ActionLog).where(ActionLog.action_type == "PID_TUNE"))
    )
    assert len(logs) == 1
    assert logs[0].session_id == "s_pidlab"
    assert logs[0].payload["scenarioId"] == "pid_altitude"
    assert logs[0].payload["passed"] is True
    assert logs[0].payload["score"] == 100

    second = client.post("/api/game/pidlab/simulate", json=payload).json()
    assert second["first_pass"] is False
    assert second["xp_awarded"] == 0
    assert second["attempts"] == 2
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO

    listing = client.get("/api/game/pidlab", params={"user_id": "u_1"}).json()
    assert listing["solved_count"] == 1
    solved = next(item for item in listing["scenarios"] if item["id"] == "pid_altitude")
    assert solved["solved"] is True
    assert solved["best_score"] == 100
    assert solved["attempts"] == 2


def test_failed_then_passing_attempt_keeps_history_and_awards_after_pass(client, seeded):
    client.post(
        "/api/game/pidlab/simulate",
        json={**_default_gains("pid_attitude"), "user_id": "u_1"},
    )
    result = client.post(
        "/api/game/pidlab/simulate",
        json={**_reference_gains("pid_attitude"), "user_id": "u_1"},
    ).json()

    assert result["attempts"] == 2
    assert result["first_pass"] is True
    assert result["xp_awarded"] == XP_PER_SCENARIO
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO

    listing = client.get("/api/game/pidlab", params={"user_id": "u_1"}).json()
    attitude = next(item for item in listing["scenarios"] if item["id"] == "pid_attitude")
    assert attitude["best_score"] == 100
    assert attitude["attempts"] == 2
    assert listing["solved_count"] == 1


def test_scenarios_are_scored_independently(client, seeded):
    client.post(
        "/api/game/pidlab/simulate",
        json={**_reference_gains("pid_attitude"), "user_id": "u_1"},
    )
    client.post(
        "/api/game/pidlab/simulate",
        json={**_reference_gains("pid_altitude"), "user_id": "u_1"},
    )

    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO * 2
    listing = client.get("/api/game/pidlab", params={"user_id": "u_1"}).json()
    assert listing["solved_count"] == 2


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        ({"scenario_id": "pid_not_exist", "kp": 1, "ki": 0, "kd": 0}, 404),
        ({"scenario_id": "pid_attitude", "kp": -1, "ki": 0, "kd": 0}, 422),
        ({"scenario_id": "pid_attitude", "kp": 1, "ki": 0, "kd": 101}, 422),
        ({"scenario_id": "pid_attitude", "kp": 1, "ki": 0}, 422),
        (
            {"scenario_id": "pid_attitude", "kp": 1, "ki": 0, "kd": 0, "user_id": "u_x"},
            404,
        ),
    ],
)
def test_invalid_simulation_requests_are_rejected(client, seeded, payload, status):
    response = client.post("/api/game/pidlab/simulate", json=payload)

    assert response.status_code == status


def test_unknown_user_cannot_list_scenarios(client, seeded):
    response = client.get("/api/game/pidlab", params={"user_id": "u_x"})

    assert response.status_code == 404


def test_metrics_are_deterministic_for_same_gains():
    scenario = SCENARIOS_BY_ID["pid_attitude"]
    first = simulate(scenario, *scenario.reference_gains)
    second = simulate(scenario, *scenario.reference_gains)

    assert first == second
    assert first.metrics.rise_time is not None
    assert first.metrics.settling_time is not None
    assert first.metrics.steady_state_error is not None


def test_disturbance_changes_curve_but_stays_finite():
    scenario = SCENARIOS_BY_ID["pid_attitude"]
    base = simulate(scenario, *scenario.reference_gains)
    disturbed = simulate(scenario, *scenario.reference_gains, (2.0, 1.0))

    assert disturbed.samples != base.samples
    assert all(isfinite(sample.output) for sample in disturbed.samples)
    assert disturbed.metrics.peak is not None and base.metrics.peak is not None
    assert disturbed.metrics.peak > base.metrics.peak


def test_api_accepts_disturbance_and_rejects_out_of_range(client, seeded):
    payload = {
        **_reference_gains("pid_attitude"),
        "disturbance_time": 2.0,
        "disturbance_magnitude": 1.0,
    }
    assert client.post("/api/game/pidlab/simulate", json=payload).status_code == 200

    beyond = {**payload, "disturbance_time": 9.0}
    assert client.post("/api/game/pidlab/simulate", json=beyond).status_code == 422

    missing_time = {**_reference_gains("pid_attitude"), "disturbance_magnitude": 1.0}
    assert client.post("/api/game/pidlab/simulate", json=missing_time).status_code == 422
