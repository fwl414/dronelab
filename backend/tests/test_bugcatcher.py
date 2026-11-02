import pytest
from sqlalchemy import select

from app.models import ActionLog, User
from app.services.bugcatcher import SCENARIOS, SCENARIOS_BY_ID, XP_PER_SCENARIO


def test_list_scenarios_does_not_leak_check_output(client, seeded):
    response = client.get("/api/game/bugcatcher")

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == len(SCENARIOS) == 3
    assert data["solved_count"] == 0
    assert data["xp_per_scenario"] == XP_PER_SCENARIO
    assert {item["id"] for item in data["scenarios"]} == set(SCENARIOS_BY_ID)
    for scenario in data["scenarios"]:
        assert scenario["solved"] is False
        assert all(check["output"] is None for check in scenario["checks"])
        # 根因候选只给文案，正确答案不会随列表下发
        assert {cause["id"] for cause in scenario["causes"]} == {
            cause.id for cause in SCENARIOS_BY_ID[scenario["id"]].causes
        }


def test_check_returns_scripted_output_and_records_log(client, seeded):
    response = client.post(
        "/api/game/bugcatcher/check",
        json={"scenario_id": "bug_uart_swap", "check_id": "check_wiring", "user_id": "u_1"},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["label"] == "逐根核对接线顺序"
    assert "TELEM2 Pin2 (TX)" in data["output"]
    assert data["clue"] is True

    logs = list(
        seeded.scalars(
            select(ActionLog).where(ActionLog.action_type == "BUG_CHECK")
        )
    )
    assert len(logs) == 1
    assert logs[0].payload["scenarioId"] == "bug_uart_swap"
    assert logs[0].payload["checkId"] == "check_wiring"


def test_check_without_user_does_not_write_log(client, seeded):
    response = client.post(
        "/api/game/bugcatcher/check",
        json={"scenario_id": "bug_baud_mismatch", "check_id": "check_ground_baud"},
    )

    assert response.status_code == 200
    assert "57600" in response.json()["output"]
    assert list(seeded.scalars(select(ActionLog))) == []


@pytest.mark.parametrize(
    ("path", "payload", "status"),
    [
        (
            "/api/game/bugcatcher/check",
            {"scenario_id": "bug_not_exist", "check_id": "check_wiring"},
            404,
        ),
        (
            "/api/game/bugcatcher/check",
            {"scenario_id": "bug_uart_swap", "check_id": "check_not_exist"},
            404,
        ),
        (
            "/api/game/bugcatcher/check",
            {"scenario_id": "bug_uart_swap", "check_id": "check_wiring", "user_id": "u_x"},
            404,
        ),
        (
            "/api/game/bugcatcher/diagnose",
            {"scenario_id": "bug_uart_swap", "cause_id": "uart_not_crossed", "user_id": "u_x"},
            404,
        ),
        (
            "/api/game/bugcatcher/diagnose",
            {"scenario_id": "bug_uart_swap", "cause_id": "not_a_cause", "user_id": "u_1"},
            422,
        ),
    ],
)
def test_invalid_scenario_check_or_cause_is_rejected(client, seeded, path, payload, status):
    response = client.post(path, json=payload)

    assert response.status_code == status


def test_unknown_user_cannot_list_scenarios(client, seeded):
    response = client.get("/api/game/bugcatcher", params={"user_id": "u_x"})

    assert response.status_code == 404


def test_wrong_cause_does_not_award_xp_or_reveal_answer(client, seeded):
    response = client.post(
        "/api/game/bugcatcher/diagnose",
        json={
            "scenario_id": "bug_uart_swap",
            "cause_id": "baud_mismatch",
            "user_id": "u_1",
        },
    )

    assert response.status_code == 200
    data = response.json()
    assert data["correct"] is False
    assert data["solved"] is False
    assert data["first_solved"] is False
    assert data["xp_awarded"] == 0
    assert data["attempts"] == 1
    assert data["answer_cause_id"] == "uart_not_crossed"
    # 判错时不提前下发解析与修复方案
    assert data["explanation"] == ""
    assert data["fix"] == ""

    assert seeded.get(User, "u_1").xp == 0
    listing = client.get("/api/game/bugcatcher", params={"user_id": "u_1"}).json()
    assert listing["solved_count"] == 0


def test_correct_cause_awards_xp_once_and_marks_solved(client, seeded):
    payload = {
        "scenario_id": "bug_uart_swap",
        "cause_id": "uart_not_crossed",
        "user_id": "u_1",
    }
    first = client.post("/api/game/bugcatcher/diagnose", json=payload).json()

    assert first["correct"] is True
    assert first["solved"] is True
    assert first["first_solved"] is True
    assert first["xp_awarded"] == XP_PER_SCENARIO
    assert first["answer_label"] == "TX/RX 没有交叉"
    assert "UART" in first["explanation"]
    assert "TELEM2 Pin2" in first["fix"]
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO

    listing = client.get("/api/game/bugcatcher", params={"user_id": "u_1"}).json()
    assert listing["solved_count"] == 1
    solved = next(item for item in listing["scenarios"] if item["id"] == "bug_uart_swap")
    assert solved["solved"] is True

    second = client.post("/api/game/bugcatcher/diagnose", json=payload).json()
    assert second["correct"] is True
    assert second["first_solved"] is False
    assert second["xp_awarded"] == 0
    assert second["attempts"] == 2
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO


def test_wrong_then_correct_counts_both_attempts(client, seeded):
    base = {"scenario_id": "bug_baud_mismatch", "user_id": "u_1"}

    client.post(
        "/api/game/bugcatcher/diagnose",
        json={**base, "cause_id": "uart_not_crossed"},
    )
    result = client.post(
        "/api/game/bugcatcher/diagnose",
        json={**base, "cause_id": "baud_mismatch"},
    ).json()

    assert result["attempts"] == 2
    assert result["first_solved"] is True
    assert result["xp_awarded"] == XP_PER_SCENARIO
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO


def test_scenarios_are_independent(client, seeded):
    client.post(
        "/api/game/bugcatcher/diagnose",
        json={
            "scenario_id": "bug_uart_swap",
            "cause_id": "uart_not_crossed",
            "user_id": "u_1",
        },
    )
    other = client.post(
        "/api/game/bugcatcher/diagnose",
        json={
            "scenario_id": "bug_mavlink_parse",
            "cause_id": "payload_len_fixed",
            "user_id": "u_1",
        },
    ).json()

    assert other["solved"] is True
    assert other["first_solved"] is True
    assert other["xp_awarded"] == XP_PER_SCENARIO
    assert seeded.get(User, "u_1").xp == XP_PER_SCENARIO * 2

    listing = client.get("/api/game/bugcatcher", params={"user_id": "u_1"}).json()
    assert listing["solved_count"] == 2
    assert [item["solved"] for item in listing["scenarios"]].count(False) == 1
