import pytest
from sqlalchemy import select

from app.models import ActionLog, User
from app.services.webusb_lab import (
    PASS_LINE,
    PREFLIGHT_IDS,
    PREFLIGHT_ITEMS,
    STEP_IDS,
    STEPS,
    TELEMETRY,
    XP_PER_DRILL,
    evaluate_drill,
)


def _full(**overrides) -> dict:
    payload = {
        "mode": "simulated",
        "steps": list(STEP_IDS),
        "preflight": list(PREFLIGHT_IDS),
        "heartbeat": True,
    }
    payload.update(overrides)
    return payload


def test_get_drill_exposes_steps_preflight_and_telemetry(client, seeded):
    response = client.get("/api/game/webusb")

    assert response.status_code == 200
    data = response.json()
    assert [step["id"] for step in data["steps"]] == list(STEP_IDS)
    assert data["steps"][0]["title"] == "请求设备"
    assert "requestDevice" in data["steps"][0]["snippet"]
    assert len(data["preflight"]) == len(PREFLIGHT_ITEMS) == 4
    assert data["preflight"][0]["label"] == "拆除桨叶"
    assert len(data["telemetry"]) == len(TELEMETRY) == 5
    assert data["telemetry"][0]["label"] == "电池电压"
    assert data["pass_line"] == PASS_LINE
    assert data["xp_per_drill"] == XP_PER_DRILL
    assert data["notes"]
    assert data["solved"] is False
    assert data["best_score"] == 0
    assert data["attempts"] == 0


def test_complete_drill_passes_without_user(client, seeded):
    response = client.post("/api/game/webusb/validate", json=_full())

    assert response.status_code == 200
    data = response.json()
    assert data["mode"] == "simulated"
    assert data["passed"] is True
    assert data["score"] == 100
    assert data["first_pass"] is False
    assert data["xp_awarded"] == 0
    assert data["attempts"] == 0
    assert data["heartbeat"] is True
    assert data["missing_steps"] == []
    assert data["out_of_order"] == []
    assert data["missing_preflight"] == []
    assert data["invalid_steps"] == []
    assert data["suggestions"]
    assert list(seeded.scalars(select(ActionLog))) == []


def test_passing_drill_awards_xp_once_and_records_log(client, seeded):
    payload = {**_full(), "user_id": "u_1", "device_label": "Pixhawk 模拟器"}

    first = client.post("/api/game/webusb/validate", json=payload).json()
    assert first["passed"] is True
    assert first["first_pass"] is True
    assert first["xp_awarded"] == XP_PER_DRILL
    assert first["attempts"] == 1
    assert first["best_score"] == 100
    assert seeded.get(User, "u_1").xp == XP_PER_DRILL

    logs = list(
        seeded.scalars(select(ActionLog).where(ActionLog.action_type == "WEBUSB_CONNECT"))
    )
    assert len(logs) == 1
    assert logs[0].session_id == "s_webusb"
    assert logs[0].payload["mode"] == "simulated"
    assert logs[0].payload["deviceLabel"] == "Pixhawk 模拟器"
    assert logs[0].payload["score"] == 100
    assert logs[0].payload["passed"] is True
    assert logs[0].payload["heartbeat"] is True
    assert logs[0].payload["stepCount"] == 6

    second = client.post("/api/game/webusb/validate", json=payload).json()
    assert second["first_pass"] is False
    assert second["xp_awarded"] == 0
    assert second["attempts"] == 2
    assert seeded.get(User, "u_1").xp == XP_PER_DRILL

    listing = client.get("/api/game/webusb", params={"user_id": "u_1"}).json()
    assert listing["solved"] is True
    assert listing["best_score"] == 100
    assert listing["attempts"] == 2


def test_out_of_order_steps_are_rejected(client, seeded):
    response = client.post(
        "/api/game/webusb/validate",
        json=_full(steps=list(reversed(STEP_IDS))),
    )

    data = response.json()
    assert data["passed"] is False
    assert data["missing_steps"] == []
    assert data["out_of_order"]
    assert data["score"] < 100
    assert any("顺序不对" in suggestion for suggestion in data["suggestions"])


def test_missing_preflight_items_lower_score_and_block_pass(client, seeded):
    response = client.post(
        "/api/game/webusb/validate",
        json=_full(preflight=["props_removed", "usb_direct"]),
    )

    data = response.json()
    assert data["passed"] is False
    assert set(data["missing_preflight"]) == {"power_stable", "firmware_match"}
    assert data["score"] < 100
    assert any("安全预检未完成" in suggestion for suggestion in data["suggestions"])


def test_missing_heartbeat_blocks_pass(client, seeded):
    response = client.post("/api/game/webusb/validate", json=_full(heartbeat=False))

    data = response.json()
    assert data["passed"] is False
    assert data["heartbeat"] is False
    assert data["score"] == 85
    assert any("心跳" in suggestion for suggestion in data["suggestions"])


def test_missing_steps_are_listed(client, seeded):
    response = client.post(
        "/api/game/webusb/validate",
        json=_full(steps=["request", "open", "configure"]),
    )

    data = response.json()
    assert data["passed"] is False
    assert set(data["missing_steps"]) == {"claim", "handshake", "telemetry"}
    assert any("claim" not in suggestion for suggestion in data["suggestions"])
    assert any("还缺少连接步骤" in suggestion for suggestion in data["suggestions"])


def test_invalid_step_and_preflight_ids_are_reported_but_ignored(client, seeded):
    response = client.post(
        "/api/game/webusb/validate",
        json=_full(
            steps=list(STEP_IDS) + ["evil_step"],
            preflight=list(PREFLIGHT_IDS) + ["evil_preflight"],
        ),
    )

    data = response.json()
    assert data["passed"] is True
    assert data["score"] == 100
    assert data["invalid_steps"] == ["evil_step"]
    assert data["invalid_preflight"] == ["evil_preflight"]


def test_failed_then_passing_attempt_awards_after_success(client, seeded):
    client.post(
        "/api/game/webusb/validate",
        json={**_full(steps=[], preflight=[], heartbeat=False), "user_id": "u_1"},
    )
    result = client.post(
        "/api/game/webusb/validate", json={**_full(), "user_id": "u_1"}
    ).json()

    assert result["attempts"] == 2
    assert result["first_pass"] is True
    assert result["xp_awarded"] == XP_PER_DRILL
    assert seeded.get(User, "u_1").xp == XP_PER_DRILL

    listing = client.get("/api/game/webusb", params={"user_id": "u_1"}).json()
    assert listing["solved"] is True
    assert listing["attempts"] == 2


def test_real_webusb_mode_is_recorded(client, seeded):
    response = client.post(
        "/api/game/webusb/validate",
        json={
            **_full(mode="webusb", device_label="VID 1209 PID 5741"),
            "user_id": "u_1",
        },
    )

    data = response.json()
    assert data["mode"] == "webusb"
    assert data["passed"] is True
    log = seeded.scalars(select(ActionLog)).first()
    assert log is not None
    assert log.payload["mode"] == "webusb"
    assert log.payload["deviceLabel"] == "VID 1209 PID 5741"


def test_web_serial_fallback_mode_is_recorded(client, seeded):
    response = client.post(
        "/api/game/webusb/validate",
        json={
            **_full(mode="webserial", device_label="串口设备（VID 0x26AC / PID 0x0011）"),
            "user_id": "u_1",
        },
    )

    data = response.json()
    assert data["mode"] == "webserial"
    assert data["passed"] is True
    assert data["feedback"] == "真实 Web Serial 设备连接流程通过，得分 100 分。"
    log = seeded.scalars(select(ActionLog)).first()
    assert log is not None
    assert log.payload["mode"] == "webserial"
    assert log.payload["deviceLabel"] == "串口设备（VID 0x26AC / PID 0x0011）"


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        (_full(mode="bluetooth"), 422),
        (_full(steps=["request"] * 21), 422),
        (_full(preflight=["props_removed"] * 13), 422),
        ({**_full(), "user_id": "u_x"}, 404),
    ],
)
def test_invalid_validation_requests_are_rejected(client, seeded, payload, status):
    response = client.post("/api/game/webusb/validate", json=payload)

    assert response.status_code == status


def test_unknown_user_cannot_load_drill(client, seeded):
    response = client.get("/api/game/webusb", params={"user_id": "u_x"})

    assert response.status_code == 404


def test_evaluation_is_deterministic():
    first = evaluate_drill("simulated", list(STEP_IDS), list(PREFLIGHT_IDS), True)
    second = evaluate_drill("simulated", list(STEP_IDS), list(PREFLIGHT_IDS), True)

    assert first == second
    assert first.passed is True
    assert first.score == 100
    assert first.suggestions[0].startswith("连接流程与安全预检全部完成")


def test_duplicate_steps_are_marked_invalid():
    result = evaluate_drill(
        "simulated",
        ["request", "request", "open", "configure", "claim", "handshake", "telemetry"],
        list(PREFLIGHT_IDS),
        True,
    )

    assert result.passed is True
    assert result.invalid_steps == ("request",)
    assert result.missing_steps == ()
