from sqlalchemy import select

from app.models import ActionLog, User


def _wire(client, task_id: str, start: str, end: str, user_id: str | None = "u_1"):
    payload = {"task_id": task_id, "start_port": start, "end_port": end}
    if user_id is not None:
        payload["user_id"] = user_id
    return client.post("/api/game/validate-wiring", json=payload)


def test_task_list_exposes_ports_but_not_answers(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()

    response = client.get("/api/game/wiring/tasks")

    assert response.status_code == 200
    tasks = response.json()
    assert [task["id"] for task in tasks] == ["telem2_ftdi", "gps_uart"]
    first = tasks[0]
    assert [port["id"] for port in first["left_ports"]] == [
        "telem2_5v",
        "telem2_tx",
        "telem2_rx",
        "telem2_gnd",
    ]
    assert first["total_pairs"] == 3
    assert first["completed"] is False
    # 每个引脚都带沙盘坐标，悬空引脚单独列出
    assert first["left_ports"][0]["x"] == 20
    assert first["left_ports"][1]["y"] == 48
    assert first["right_ports"][0]["x"] == 80
    assert [port["id"] for port in first["floating_ports"]] == [
        "telem2_5v",
        "ftdi_vcc",
    ]
    assert tasks[1]["floating_ports"] == []
    # 答案与禁止规则都必须留在服务端
    assert "correct_pairs" not in first
    assert "forbidden" not in first


def test_correct_pair_awards_xp_once(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()

    first = _wire(client, "telem2_ftdi", "telem2_tx", "ftdi_rx")
    assert first.status_code == 200
    body = first.json()
    assert body["correct"] is True
    assert body["xp_awarded"] == 10
    assert body["task_completed"] is False
    assert ["telem2_tx", "ftdi_rx"] in body["connected_pairs"]

    # 反接同一条线也算同一对，不重复加分
    repeat = _wire(client, "telem2_ftdi", "ftdi_rx", "telem2_tx").json()
    assert repeat["correct"] is True
    assert repeat["xp_awarded"] == 0
    assert len(repeat["connected_pairs"]) == 1

    db.expire_all()
    assert db.get(User, "u_1").xp == 10
    logs = list(db.scalars(select(ActionLog)))
    assert len(logs) == 2
    assert all(log.action_type == "WIRE_CONNECT" for log in logs)


def test_forbidden_power_pin_gets_specific_feedback(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()

    response = _wire(client, "telem2_ftdi", "telem2_5v", "ftdi_vcc")

    assert response.status_code == 200
    body = response.json()
    assert body["correct"] is False
    assert body["xp_awarded"] == 0
    assert "悬空" in body["feedback"]
    assert body["connected_pairs"] == []


def test_same_side_connection_is_rejected_with_specific_feedback(client, db):
    response = _wire(client, "gps_uart", "fc_tx", "fc_rx", user_id=None)

    body = response.json()
    assert body["correct"] is False
    assert body["xp_awarded"] == 0
    assert "同一侧" in body["feedback"]
    assert body["connected_pairs"] == []


def test_reusing_a_connected_pin_is_rejected_as_short_circuit(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()
    assert _wire(client, "telem2_ftdi", "telem2_tx", "ftdi_rx").json()["correct"] is True

    response = _wire(client, "telem2_ftdi", "telem2_tx", "ftdi_tx")

    body = response.json()
    assert body["correct"] is False
    assert body["xp_awarded"] == 0
    assert "短路" in body["feedback"]
    # 已接对的那条线不受影响
    assert body["connected_pairs"] == [["telem2_tx", "ftdi_rx"]]


def test_completing_task_adds_bonus_and_marks_completed(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()

    assert _wire(client, "telem2_ftdi", "telem2_tx", "ftdi_rx").json()["xp_awarded"] == 10
    assert _wire(client, "telem2_ftdi", "telem2_rx", "ftdi_tx").json()["xp_awarded"] == 10
    final = _wire(client, "telem2_ftdi", "telem2_gnd", "ftdi_gnd").json()

    assert final["correct"] is True
    assert final["xp_awarded"] == 30
    assert final["task_completed"] is True
    assert len(final["connected_pairs"]) == 3

    db.expire_all()
    assert db.get(User, "u_1").xp == 50


def test_anonymous_validation_scores_without_persisting(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()

    response = _wire(client, "gps_uart", "fc_rx", "gps_tx", user_id=None)

    assert response.status_code == 200
    assert response.json()["correct"] is True
    assert response.json()["xp_awarded"] == 0
    assert db.get(User, "u_1").xp == 0
    assert list(db.scalars(select(ActionLog))) == []


def test_invalid_task_port_and_user_are_rejected(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()

    assert _wire(client, "not_a_task", "a", "b").status_code == 404
    assert _wire(client, "telem2_ftdi", "telem2_tx", "unknown_pin").status_code == 422
    assert _wire(client, "telem2_ftdi", "telem2_tx", "telem2_tx").status_code == 422
    assert _wire(client, "telem2_ftdi", "telem2_tx", "ftdi_rx", user_id="u_missing").status_code == 404
    assert client.get("/api/game/wiring/tasks?user_id=u_missing").status_code == 404


def test_task_list_restores_connected_pairs_for_user(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()
    _wire(client, "telem2_ftdi", "telem2_tx", "ftdi_rx")

    response = client.get("/api/game/wiring/tasks?user_id=u_1")

    tasks = {task["id"]: task for task in response.json()}
    assert tasks["telem2_ftdi"]["connected_pairs"] == [["telem2_tx", "ftdi_rx"]]
    assert tasks["telem2_ftdi"]["completed"] is False
    assert tasks["gps_uart"]["connected_pairs"] == []
