import pytest

from app.models import ArenaMatch


def claim(client, username: str) -> dict[str, str]:
    response = client.post("/api/auth/claim", json={"username": username})
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


POST_PAYLOAD = {
    "title": "室内巡检机配置分享",
    "summary": "4S 动力配光流定位，走廊低速巡检稳定。",
    "content": "整机 650mm 轴距，2216 电机配 1045 桨，光流加激光定高，"
    "参数上限压低到 1 m/s，适合走廊与设备间巡检。",
    "category": "HARDWARE",
    "tags": ["巡检", "PX4", "巡检"],
}


@pytest.fixture()
def arena(db) -> ArenaMatch:
    match = ArenaMatch(
        id="ar_1",
        title="动力方案对比",
        description="6S 还是 4S？",
        category="HARDWARE",
        option_a_title="6S 5000mAh",
        option_a_detail="电流低、温升小",
        option_b_title="4S 8000mAh",
        option_b_detail="容量大、采购方便",
        status="OPEN",
    )
    db.add(match)
    db.commit()
    return match


def test_publish_and_like_showcase_post(client, seeded):
    headers = claim(client, "author_showcase")

    created = client.post("/api/showcase/posts", json=POST_PAYLOAD, headers=headers)
    assert created.status_code == 201
    body = created.json()
    assert body["like_count"] == 0
    assert body["author_name"]
    # 重复标签在服务端去重
    assert body["tags"] == ["巡检", "PX4"]

    listing = client.get("/api/showcase/posts")
    assert listing.status_code == 200
    assert [row["id"] for row in listing.json()] == [body["id"]]

    liked = client.post(f"/api/showcase/posts/{body['id']}/like", headers=headers)
    assert liked.status_code == 200
    assert liked.json() == {"post_id": body["id"], "liked": True, "like_count": 1}

    # 同一用户再次点赞即取消
    unliked = client.post(f"/api/showcase/posts/{body['id']}/like", headers=headers)
    assert unliked.json()["liked"] is False
    assert unliked.json()["like_count"] == 0

    # 带令牌的列表返回当前用户的点赞状态
    client.post(f"/api/showcase/posts/{body['id']}/like", headers=headers)
    authed = client.get("/api/showcase/posts", headers=headers).json()[0]
    assert authed["liked"] is True


def test_arena_vote_is_unique_per_user(client, seeded, arena):
    headers = claim(client, "voter_1")

    before = client.get("/api/showcase/arenas").json()[0]
    assert before["vote_a"] == 0 and before["voted_side"] is None

    voted = client.post(
        f"/api/showcase/arenas/{arena.id}/vote", json={"side": "A"}, headers=headers
    )
    assert voted.status_code == 200
    assert voted.json()["vote_a"] == 1
    assert voted.json()["side"] == "A"

    duplicate = client.post(
        f"/api/showcase/arenas/{arena.id}/vote", json={"side": "B"}, headers=headers
    )
    assert duplicate.status_code == 409

    mine = client.get("/api/showcase/arenas", headers=headers).json()[0]
    assert mine["voted_side"] == "A"
    assert mine["vote_a"] == 1 and mine["vote_b"] == 0


def test_voting_on_closed_arena_is_rejected(client, seeded, arena):
    arena.status = "CLOSED"
    seeded.commit()
    headers = claim(client, "voter_closed")

    response = client.post(
        f"/api/showcase/arenas/{arena.id}/vote", json={"side": "A"}, headers=headers
    )

    assert response.status_code == 409


def test_crash_records_can_be_filtered_by_cause_and_damage(client, seeded):
    headers = claim(client, "crash_author")
    payload = {
        "title": "起飞后姿态失控撞地",
        "aircraft": "F450 训练机",
        "cause_tag": "ATTITUDE",
        "damage_level": 3,
        "loss_amount": 860,
        "description": "换桨后未检查电机转向，起飞 8 秒横滚失控，侧翻撞地。",
        "lesson": "换桨后必须做电机顺序与转向检查。",
        "log_name": "2026-10-18_roll.jsonl",
    }

    created = client.post("/api/showcase/crashes", json=payload, headers=headers)
    assert created.status_code == 201
    body = created.json()
    assert body["damage_level"] == 3
    assert body["loss_amount"] == 860

    filtered = client.get(
        "/api/showcase/crashes", params={"cause_tag": "ATTITUDE", "damage_level": 3}
    ).json()
    assert [row["id"] for row in filtered] == [body["id"]]

    assert (
        client.get(
            "/api/showcase/crashes", params={"cause_tag": "POWER"}
        ).json()
        == []
    )
    assert client.get(f"/api/showcase/crashes/{body['id']}").json()["title"] == payload["title"]


def test_showcase_requires_auth_for_writes(client, seeded):
    assert client.post("/api/showcase/posts", json=POST_PAYLOAD).status_code == 401
    assert client.post("/api/showcase/crashes", json={}).status_code == 401
