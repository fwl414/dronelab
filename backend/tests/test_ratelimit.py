"""频控：发布/作答/举报/建房超限返回 429。"""

import pytest
from fastapi import HTTPException

from app.core.ratelimit import limiter
from app.models import CommunityEntry
from app.models.knowledge import utcnow
from app.services import community, room

ENTRY_PAYLOAD = {
    "title": "频控测试题目",
    "category": "PROTOCOL",
    "difficulty": 1,
    "question": "频控测试用题：串口通信前必须一致的是？",
    "options": ["线材颜色", "波特率", "外壳材质"],
    "answer_index": 1,
    "explanation": "双方波特率必须一致。",
}


def claim(client, username: str) -> tuple[str, dict[str, str]]:
    response = client.post("/api/auth/claim", json={"username": username})
    assert response.status_code == 201, response.text
    data = response.json()
    return data["user"]["id"], {"Authorization": f"Bearer {data['token']}"}


def make_entry(db, entry_id: str) -> None:
    db.add(
        CommunityEntry(
            id=entry_id,
            author_id="u_1",
            title="他人发布的社区题目",
            category="PROTOCOL",
            difficulty=1,
            question="下列哪一项是 UART 的必需配置？",
            options=["线材颜色", "波特率", "外壳材质"],
            answer_index=1,
            explanation="双方波特率必须一致。",
            status="PUBLISHED",
            published_at=utcnow(),
        )
    )
    db.commit()


def test_limiter_window_and_reset():
    limiter.hit("unit", "u_1", limit=2, window_seconds=10, now=0)
    limiter.hit("unit", "u_1", limit=2, window_seconds=10, now=1)
    with pytest.raises(HTTPException) as error:
        limiter.hit("unit", "u_1", limit=2, window_seconds=10, now=2)
    assert error.value.status_code == 429
    # 窗口过期后重新计数
    limiter.hit("unit", "u_1", limit=2, window_seconds=10, now=10.1)
    # 不同用户互不影响
    limiter.hit("unit", "u_2", limit=2, window_seconds=10, now=10.2)
    limiter.reset()
    limiter.hit("unit", "u_1", limit=2, window_seconds=10, now=11)


def test_publish_daily_limit(client, seeded):
    _, author = claim(client, "author_limit")
    for _ in range(community.PUBLISH_DAILY_LIMIT):
        created = client.post("/api/community/entries", json=ENTRY_PAYLOAD, headers=author)
        assert created.status_code == 201, created.text

    blocked = client.post("/api/community/entries", json=ENTRY_PAYLOAD, headers=author)
    assert blocked.status_code == 429
    assert blocked.json()["detail"] == "操作过于频繁，请稍后再试"

    # 限额按用户隔离
    _, other = claim(client, "author_other")
    assert (
        client.post("/api/community/entries", json=ENTRY_PAYLOAD, headers=other).status_code == 201
    )


def test_play_per_minute_limit(client, seeded, db, monkeypatch):
    monkeypatch.setattr(community, "PLAY_PER_MINUTE_LIMIT", 2)
    make_entry(db, "ce_play")
    _, learner = claim(client, "learner_limit")

    for _ in range(2):
        played = client.post(
            "/api/community/entries/ce_play/play",
            json={"selected_index": 1},
            headers=learner,
        )
        assert played.status_code == 200, played.text

    blocked = client.post(
        "/api/community/entries/ce_play/play",
        json={"selected_index": 1},
        headers=learner,
    )
    assert blocked.status_code == 429


def test_report_daily_limit(client, seeded, db, monkeypatch):
    monkeypatch.setattr(community, "REPORT_DAILY_LIMIT", 2)
    for index in range(3):
        make_entry(db, f"ce_report_{index}")
    _, reporter = claim(client, "reporter_limit")

    for index in range(2):
        reported = client.post(
            f"/api/community/entries/ce_report_{index}/reports",
            json={"reason": "SPAM"},
            headers=reporter,
        )
        assert reported.status_code == 201, reported.text

    blocked = client.post(
        "/api/community/entries/ce_report_2/reports",
        json={"reason": "SPAM"},
        headers=reporter,
    )
    assert blocked.status_code == 429


def test_room_create_hourly_limit(client, seeded, db, monkeypatch):
    monkeypatch.setattr(room, "ROOM_CREATE_HOURLY_LIMIT", 2)
    make_entry(db, "ce_room_limit")
    _, host = claim(client, "host_limit")

    for _ in range(2):
        created = client.post(
            "/api/rooms",
            json={"entry_ids": ["ce_room_limit"], "question_count": 1},
            headers=host,
        )
        assert created.status_code == 201, created.text

    blocked = client.post(
        "/api/rooms",
        json={"entry_ids": ["ce_room_limit"], "question_count": 1},
        headers=host,
    )
    assert blocked.status_code == 429
