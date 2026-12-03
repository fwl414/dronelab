"""实时房间：建房、加入、实时作答、重连恢复与结算。"""

from time import monotonic

import pytest
from starlette.websockets import WebSocketDisconnect

from app.models import CommunityEntry, RoomMatch, RoomParticipant, User
from app.models.knowledge import utcnow
from app.services import room


@pytest.fixture(autouse=True)
def _clean_rooms():
    """房间状态是进程内单例，用例间必须清空，避免串房。"""
    room.manager.rooms.clear()
    yield
    room.manager.rooms.clear()


def claim(client, username: str) -> tuple[str, dict[str, str]]:
    response = client.post("/api/auth/claim", json={"username": username})
    assert response.status_code == 201, response.text
    data = response.json()
    return data["user"]["id"], {"Authorization": f"Bearer {data['token']}"}


def make_entry(db, entry_id: str = "ce_room", status: str = "PUBLISHED") -> None:
    db.add(
        CommunityEntry(
            id=entry_id,
            author_id="u_1",
            title="房间用社区题",
            category="PROTOCOL",
            difficulty=1,
            question="房间内答题由哪一端权威计时？",
            options=["客户端计时", "服务端计时", "房主计时"],
            answer_index=1,
            explanation="服务端权威计时。",
            status=status,
            published_at=utcnow() if status == "PUBLISHED" else None,
        )
    )
    db.commit()


def ws_connect(client, room_id: str, headers: dict[str, str]):
    token = headers["Authorization"].split(" ", 1)[1]
    return client.websocket_connect(f"/api/rooms/{room_id}/ws?token={token}")


def recv_until(websocket, kind: str, limit: int = 50) -> dict:
    for _ in range(limit):
        message = websocket.receive_json()
        if message.get("type") == kind:
            return message
    raise AssertionError(f"未收到类型为 {kind} 的消息")


def test_create_room_with_community_and_builtin(client, seeded, db):
    make_entry(db)
    host_id, host = claim(client, "host1")

    community_only = client.post(
        "/api/rooms",
        json={"entry_ids": ["ce_room"], "question_count": 1, "seconds_per_question": 10},
        headers=host,
    )
    assert community_only.status_code == 201, community_only.text
    body = community_only.json()
    assert body["status"] == "WAITING"
    assert body["question_source"] == "COMMUNITY"
    assert body["question_count"] == 1
    assert [row["user_id"] for row in body["participants"]] == [host_id]
    assert body["ranking"] == []

    mixed = client.post(
        "/api/rooms",
        json={"entry_ids": ["ce_room"], "include_builtin": True, "question_count": 3},
        headers=host,
    )
    assert mixed.status_code == 201
    assert mixed.json()["question_source"] == "MIXED"
    # 内置题库仅 kn_1 下有一道已发布题，因此最多补到 2 道
    assert mixed.json()["question_count"] == 2

    make_entry(db, entry_id="ce_pending", status="PENDING")
    assert (
        client.post("/api/rooms", json={"entry_ids": ["ce_pending"]}, headers=host).status_code == 404
    )
    assert client.post("/api/rooms", json={}, headers=host).status_code == 422
    assert client.post("/api/rooms", json={}).status_code == 401


def test_join_and_start_rules(client, seeded, db):
    make_entry(db)
    host_id, host = claim(client, "host1")
    guest_id, guest = claim(client, "guest1")
    _, outsider = claim(client, "outsider1")

    room_id = client.post("/api/rooms", json={"entry_ids": ["ce_room"]}, headers=host).json()["id"]

    joined = client.post(f"/api/rooms/{room_id}/join", headers=guest)
    assert joined.status_code == 200
    assert {row["user_id"] for row in joined.json()["participants"]} == {host_id, guest_id}

    assert client.post(f"/api/rooms/{room_id}/join", headers=guest).status_code == 409
    assert client.post(f"/api/rooms/{room_id}/join", headers=host).status_code == 409
    assert client.post(f"/api/rooms/{room_id}/start", headers=guest).status_code == 403
    assert client.post(f"/api/rooms/{room_id}/start", headers=outsider).status_code == 403

    started = client.post(f"/api/rooms/{room_id}/start", headers=host)
    assert started.status_code == 200
    assert started.json()["status"] == "PLAYING"
    assert started.json()["current_index"] == 0

    assert client.post(f"/api/rooms/{room_id}/start", headers=host).status_code == 409
    assert client.post(f"/api/rooms/{room_id}/join", headers=outsider).status_code == 409

    assert client.get("/api/rooms/missing").status_code == 404
    assert client.post("/api/rooms/missing/join", headers=guest).status_code == 404


def test_room_capacity(client, seeded, db, monkeypatch):
    monkeypatch.setattr(room, "MAX_PARTICIPANTS", 2)
    make_entry(db)
    _, host = claim(client, "host1")
    _, guest = claim(client, "guest1")
    _, extra = claim(client, "extra1")

    room_id = client.post("/api/rooms", json={"entry_ids": ["ce_room"]}, headers=host).json()["id"]
    assert client.post(f"/api/rooms/{room_id}/join", headers=guest).status_code == 200
    filled = client.post(f"/api/rooms/{room_id}/join", headers=extra)
    assert filled.status_code == 409
    assert "房间已满" in filled.json()["detail"]


def test_websocket_auto_joins_and_broadcasts(client, seeded, db):
    make_entry(db)
    host_id, host = claim(client, "host1")
    guest_id, guest = claim(client, "guest1")
    room_id = client.post("/api/rooms", json={"entry_ids": ["ce_room"]}, headers=host).json()["id"]

    with ws_connect(client, room_id, host) as host_ws:
        assert recv_until(host_ws, "state")["room"]["status"] == "WAITING"
        with ws_connect(client, room_id, guest) as guest_ws:
            guest_state = recv_until(guest_ws, "state")
            assert {row["user_id"] for row in guest_state["room"]["participants"]} == {
                host_id,
                guest_id,
            }
            # 房主通过 revision 轮询收到新成员
            host_state = recv_until(host_ws, "state")
            assert len(host_state["room"]["participants"]) == 2

    assert db.get(RoomParticipant, (room_id, guest_id)) is not None


def test_realtime_match_settles_and_awards_xp(client, seeded, db):
    make_entry(db)
    host_id, host = claim(client, "host1")
    guest_id, guest = claim(client, "guest1")

    room_id = client.post(
        "/api/rooms",
        json={"entry_ids": ["ce_room"], "seconds_per_question": 20},
        headers=host,
    ).json()["id"]
    assert client.post(f"/api/rooms/{room_id}/join", headers=guest).status_code == 200
    assert client.post(f"/api/rooms/{room_id}/start", headers=host).status_code == 200

    with ws_connect(client, room_id, host) as host_ws, ws_connect(client, room_id, guest) as guest_ws:
        assert recv_until(host_ws, "state")["room"]["status"] == "PLAYING"
        host_question = recv_until(host_ws, "question")
        assert host_question["index"] == 0
        assert "answer_index" not in host_question["question"]
        assert recv_until(guest_ws, "question")["index"] == 0

        host_ws.send_json({"type": "answer", "question_index": 0, "selected_index": 1})
        host_result = recv_until(host_ws, "answer_result")
        assert host_result["correct"] is True
        assert host_result["gain"] >= 100

        guest_ws.send_json({"type": "answer", "question_index": 0, "selected_index": 0})
        guest_result = recv_until(guest_ws, "answer_result")
        assert guest_result["correct"] is False
        assert guest_result["gain"] == 0

        finished = recv_until(host_ws, "finished")
        assert finished["room"]["status"] == "FINISHED"
        assert recv_until(guest_ws, "finished")["ranking"][0]["user_id"] == host_id

    db.expire_all()
    assert db.get(User, host_id).xp == 20  # 完赛 5 + 第一名 15
    assert db.get(User, guest_id).xp == 5  # 完赛 5
    assert db.get(RoomMatch, room_id).status == "FINISHED"
    host_row = db.get(RoomParticipant, (room_id, host_id))
    assert host_row.correct_count == 1
    assert host_row.score > 0

    # 内存状态清空后仍能从数据库读到结算排名
    room.manager.rooms.clear()
    detail = client.get(f"/api/rooms/{room_id}")
    assert detail.status_code == 200
    assert detail.json()["status"] == "FINISHED"
    assert detail.json()["ranking"][0]["user_id"] == host_id


def test_answer_validation(client, seeded, db):
    make_entry(db)
    host_id, host = claim(client, "host1")
    guest_id, guest = claim(client, "guest1")

    room_id = client.post(
        "/api/rooms",
        json={"entry_ids": ["ce_room"], "question_count": 1, "seconds_per_question": 60},
        headers=host,
    ).json()["id"]
    assert client.post(f"/api/rooms/{room_id}/join", headers=guest).status_code == 200

    # 未开局时作答与未知消息都应被拒绝
    with ws_connect(client, room_id, host) as ws:
        assert recv_until(ws, "state")["room"]["status"] == "WAITING"
        ws.send_json({"type": "ping"})
        assert recv_until(ws, "pong") == {"type": "pong"}
        ws.send_json({"type": "answer", "question_index": 0, "selected_index": 0})
        assert recv_until(ws, "error")["detail"] == "对局尚未开始"
        ws.send_json({"type": "dance"})
        assert "未知消息类型" in recv_until(ws, "error")["detail"]

    assert client.post(f"/api/rooms/{room_id}/start", headers=host).status_code == 200
    state = room.manager.get(room_id)
    assert state is not None
    host_conn = room.RoomConnection(websocket=None, loop=None, user_id=host_id)
    guest_conn = room.RoomConnection(websocket=None, loop=None, user_id=guest_id)
    stranger_conn = room.RoomConnection(websocket=None, loop=None, user_id="u_missing")

    def apply(conn, selected_index):
        return room.manager._apply_answer(
            state, conn, {"question_index": 0, "selected_index": selected_index}
        )

    assert apply(host_conn, "x")[0] == "作答选项不合法"
    assert apply(host_conn, 9)[0] == "作答选项超出范围"
    assert apply(stranger_conn, 0)[0] == "你不在该房间"

    # 题号必填且不允许 bool / 浮点数 / 字符串被当作整数。
    for payload in [
        {},
        {"index": 0},
        *({"question_index": value} for value in [None, False, True, 0.0, "0", [], {}]),
    ]:
        reason, result = room.manager._apply_answer(
            state, host_conn, {**payload, "selected_index": 1}
        )
        assert reason == "题号不合法" and result == {}
    for index in [-1, 1]:
        reason, result = room.manager._apply_answer(
            state, host_conn, {"question_index": index, "selected_index": 1}
        )
        assert reason == "题号与当前题目不一致" and result == {}
    participant = state.participants[host_id]
    assert (participant.score, participant.correct_count, participant.total_ms) == (0, 0, 0)
    assert participant.answered_index == -1

    reason, result = apply(host_conn, 1)
    assert reason is None and result["correct"] is True
    before_duplicate = vars(participant).copy()
    assert apply(host_conn, 0)[0] == "本题已作答"
    assert vars(participant) == before_duplicate

    # 超时作答不计分
    state.question_started_at = monotonic() - (state.seconds_per_question + 1)
    assert apply(guest_conn, 1)[0] == "本题已超时"


def test_question_payload_restores_own_answer_after_reconnect():
    questions = [
        room.QuestionView(str(index), "题目", ["A", "B"], "PROTOCOL", 1, "quiz", 0)
        for index in range(2)
    ]
    state = room.RoomState(
        id="rm_resume",
        host_id="host",
        status="PLAYING",
        question_source="COMMUNITY",
        questions=questions,
        seconds_per_question=20,
        created_at=utcnow(),
        current_index=0,
        question_started_at=monotonic(),
        deadline=monotonic() + 20,
    )
    state.participants["host"] = room.ParticipantState("host", "host", utcnow(), connected=True)
    state.participants["guest"] = room.ParticipantState("guest", "guest", utcnow(), connected=True)
    reason, result = room.manager._apply_answer(
        state,
        room.RoomConnection(websocket=None, loop=None, user_id="host"),
        {"question_index": 0, "selected_index": 0},
    )
    assert reason is None and result["correct"] is True

    host_payload = room.manager.question_payload(state, "host")
    guest_payload = room.manager.question_payload(state, "guest")
    anonymous_payload = room.manager.question_payload(state)

    assert host_payload["your_answer"] == {
        "index": 0,
        "selected_index": 0,
        "answer_index": 0,
        "correct": True,
        "gain": result["gain"],
        "score": result["gain"],
    }
    assert "your_answer" not in guest_payload
    assert "your_answer" not in anonymous_payload

    # 下一题不能沿用上一题的作答反馈
    state.current_index = 1
    assert "your_answer" not in room.manager.question_payload(state, "host")


def test_reconnect_restores_play_state(client, seeded, db):
    make_entry(db)
    host_id, host = claim(client, "host1")
    room_id = client.post(
        "/api/rooms",
        json={
            "entry_ids": ["ce_room"],
            "include_builtin": True,
            "question_count": 2,
            "seconds_per_question": 60,
        },
        headers=host,
    ).json()["id"]
    assert client.post(f"/api/rooms/{room_id}/start", headers=host).status_code == 200

    with ws_connect(client, room_id, host) as ws:
        assert recv_until(ws, "question")["index"] == 0
        ws.send_json({"type": "answer", "question_index": 0, "selected_index": 1})
        assert recv_until(ws, "answer_result")["correct"] is True
        # 唯一在线成员作答后立即推进到下一题
        assert recv_until(ws, "question")["index"] == 1

    # 断线重连后从内存状态恢复题号与已有分数
    with ws_connect(client, room_id, host) as ws:
        restored = recv_until(ws, "state")["room"]
        assert restored["status"] == "PLAYING"
        assert restored["current_index"] == 1
        assert restored["participants"][0]["score"] > 0
        assert recv_until(ws, "question")["index"] == 1


@pytest.mark.parametrize("user_id", ["host", "guest"])
def test_detach_replaced_connection_keeps_current_participant_online(monkeypatch, user_id):
    state = room.RoomState(
        id="rm_reconnect",
        host_id="host",
        status="WAITING",
        question_source="COMMUNITY",
        questions=[],
        seconds_per_question=20,
        created_at=utcnow(),
        participants={
            user_id: room.ParticipantState(user_id, user_id, utcnow()),
        },
    )
    old = room.RoomConnection(websocket=None, loop=None, user_id=user_id)
    current = room.RoomConnection(websocket=None, loop=None, user_id=user_id)
    room.manager.attach(state, old, None)
    room.manager.attach(state, current, None)
    assert old.connected is False
    revision = state.revision
    offline_since = state.host_offline_since
    host_checks = []
    monkeypatch.setattr(room.manager, "maybe_transfer_host", lambda *args: host_checks.append(args))

    room.manager.detach(state, old, None)

    assert state.connections[user_id] is current
    assert current.connected is True
    assert state.participants[user_id].connected is True
    assert state.host_id == "host"
    assert state.host_offline_since == offline_since
    assert state.revision == revision
    assert host_checks == []

    # 真正的当前连接离开时仍要更新在线状态并检查房主掉线。
    room.manager.detach(state, current, None)
    assert user_id not in state.connections
    assert current.connected is False
    assert state.participants[user_id].connected is False
    assert state.revision == revision + 1
    assert len(host_checks) == 1
    assert (state.host_offline_since is not None) == (user_id == "host")


def test_answers_cannot_be_replayed_after_question_advances(client, seeded, db):
    make_entry(db, entry_id="ce_first")
    make_entry(db, entry_id="ce_second")
    host_id, host = claim(client, "host1")
    room_id = client.post(
        "/api/rooms",
        json={
            "entry_ids": ["ce_first", "ce_second"],
            "question_count": 2,
            "seconds_per_question": 60,
        },
        headers=host,
    ).json()["id"]
    assert client.post(f"/api/rooms/{room_id}/start", headers=host).status_code == 200

    with ws_connect(client, room_id, host) as ws:
        first = recv_until(ws, "question")
        answer = {"type": "answer", "question_index": first["index"], "selected_index": 1}
        ws.send_json(answer)
        assert recv_until(ws, "answer_result")["correct"] is True
        second = recv_until(ws, "question")
        assert second["index"] == 1
        state = room.manager.get(room_id)
        participant = state.participants[host_id]
        before = vars(participant).copy()

        for payload, detail in [
            (answer, "题号与当前题目不一致"),
            ({**answer, "question_index": 2}, "题号与当前题目不一致"),
            ({"type": "answer", "selected_index": 1}, "题号不合法"),
        ]:
            ws.send_json(payload)
            assert recv_until(ws, "error")["detail"] == detail
            assert vars(participant) == before
            assert state.current_index == 1
            assert state.status == "PLAYING"

        ws.send_json({**answer, "question_index": second["index"]})
        result = recv_until(ws, "answer_result")
        assert result["index"] == 1 and result["correct"] is True
        assert recv_until(ws, "finished")["ranking"][0]["correct_count"] == 2


def test_host_transfer_after_offline(client, seeded, db):
    make_entry(db)
    host_id, host = claim(client, "host1")
    guest_id, guest = claim(client, "guest1")
    room_id = client.post("/api/rooms", json={"entry_ids": ["ce_room"]}, headers=host).json()["id"]
    assert client.post(f"/api/rooms/{room_id}/join", headers=guest).status_code == 200

    state = room.manager.get(room_id)
    assert state is not None and state.host_id == host_id

    # 未到交接阈值时保持不变
    state.host_offline_since = monotonic()
    room.manager.maybe_transfer_host(state, db)
    assert state.host_id == host_id

    # 超过阈值后移交给成员，并同步落库
    state.host_offline_since = monotonic() - room.HOST_TRANSFER_DELAY_SECONDS - 1
    room.manager.maybe_transfer_host(state, db)
    assert state.host_id == guest_id
    db.expire_all()
    assert db.get(RoomMatch, room_id).host_id == guest_id

    # 只剩房主时无处可移交
    state.participants = {state.host_id: state.participants[state.host_id]}
    assert room.manager.transfer_host(state, db) is None


def test_websocket_rejections(client, seeded, db):
    make_entry(db)
    _, host = claim(client, "host1")
    _, outsider = claim(client, "outsider1")
    room_id = client.post("/api/rooms", json={"entry_ids": ["ce_room"]}, headers=host).json()["id"]
    token = host["Authorization"].split(" ", 1)[1]

    with client.websocket_connect(f"/api/rooms/{room_id}/ws") as ws:
        assert ws.receive_json()["detail"] == "缺少访问令牌"
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()

    with client.websocket_connect(f"/api/rooms/{room_id}/ws?token=bad.token") as ws:
        assert ws.receive_json()["detail"]
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()

    with client.websocket_connect(f"/api/rooms/missing/ws?token={token}") as ws:
        assert "不存在" in ws.receive_json()["detail"]
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()

    assert client.post(f"/api/rooms/{room_id}/start", headers=host).status_code == 200
    outsider_token = outsider["Authorization"].split(" ", 1)[1]
    with client.websocket_connect(f"/api/rooms/{room_id}/ws?token={outsider_token}") as ws:
        assert ws.receive_json()["detail"] == "对局已开始，无法加入"

    state = room.manager.get(room_id)
    assert state is not None
    room.manager._finish(state, db)
    with client.websocket_connect(f"/api/rooms/{room_id}/ws?token={token}") as ws:
        assert ws.receive_json()["detail"] == "对局已结束"
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()
