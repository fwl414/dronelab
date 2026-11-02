import pytest

from app.core.config import get_settings
from app.models import CommunityEntry, CommunityReport, User
from app.models.knowledge import utcnow

ENTRY_PAYLOAD = {
    "title": "串口电平匹配问题",
    "category": "PROTOCOL",
    "difficulty": 2,
    "question": "TTL 串口对接 RS232 设备时最需要关注什么？",
    "options": ["线材颜色", "电平转换", "波特率奇偶校验", "引脚数量"],
    "answer_index": 1,
    "explanation": "TTL 与 RS232 电平不同，必须做电平转换。",
}


def claim(client, username: str) -> tuple[str, dict[str, str]]:
    response = client.post("/api/auth/claim", json={"username": username})
    assert response.status_code == 201, response.text
    data = response.json()
    return data["user"]["id"], {"Authorization": f"Bearer {data['token']}"}


def make_entry(db, entry_id: str = "ce_1", status: str = "PUBLISHED") -> None:
    db.add(
        CommunityEntry(
            id=entry_id,
            author_id="u_1",
            title="内置作者发布的社区题目",
            category="PROTOCOL",
            difficulty=1,
            question="下列哪一项是 UART 的必需配置？",
            options=["线材颜色", "波特率", "外壳材质"],
            answer_index=1,
            explanation="双方波特率必须一致。",
            status=status,
            published_at=utcnow() if status == "PUBLISHED" else None,
        )
    )
    db.commit()


@pytest.fixture()
def admin(client, monkeypatch):
    monkeypatch.setenv("ADMIN_USERNAMES", "admin1")
    get_settings.cache_clear()
    user_id, headers = claim(client, "admin1")
    yield user_id, headers
    get_settings.cache_clear()


def test_entry_publish_flow(client, seeded, admin):
    _, author = claim(client, "author1")
    created = client.post("/api/community/entries", json=ENTRY_PAYLOAD, headers=author)
    assert created.status_code == 201
    body = created.json()
    assert body["status"] == "PENDING"
    assert "answer_index" not in body
    entry_id = body["id"]

    # 待审内容不外泄
    assert client.get("/api/community/entries").json() == []
    assert client.get(f"/api/community/entries/{entry_id}").status_code == 404
    own = client.get("/api/community/entries/mine", headers=author)
    assert own.status_code == 200 and [row["id"] for row in own.json()] == [entry_id]

    admin_id, admin_headers = admin
    assert admin_id
    queue = client.get("/api/community/review/queue", headers=admin_headers)
    assert queue.status_code == 200
    assert queue.json()[0]["answer_index"] == 1
    assert client.get("/api/community/review/queue", headers=author).status_code == 403

    rejected = client.post(
        f"/api/community/review/{entry_id}",
        json={"action": "reject", "note": "题干不够清晰"},
        headers=admin_headers,
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "REJECTED"
    assert rejected.json()["review_note"] == "题干不够清晰"

    # 改稿后必须重新进入待审
    updated = client.put(
        f"/api/community/entries/{entry_id}",
        json={**ENTRY_PAYLOAD, "title": "串口电平匹配问题（修订）"},
        headers=author,
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == "PENDING"
    assert updated.json()["review_note"] is None

    approved = client.post(
        f"/api/community/review/{entry_id}", json={"action": "approve"}, headers=admin_headers
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "PUBLISHED"

    listed = client.get("/api/community/entries").json()
    assert [row["id"] for row in listed] == [entry_id]
    detail = client.get(f"/api/community/entries/{entry_id}")
    assert detail.status_code == 200
    assert "answer_index" not in detail.json()
    assert detail.json()["author_name"] == "author1"


def test_play_awards_xp_once_and_skips_author(client, seeded, db):
    make_entry(db)
    learner_id, learner = claim(client, "learner1")

    first = client.post(
        "/api/community/entries/ce_1/play", json={"selected_index": 1}, headers=learner
    )
    assert first.status_code == 200
    assert first.json()["correct"] is True
    assert first.json()["xp_awarded"] == 10
    assert first.json()["already_credited"] is False
    assert db.get(User, learner_id).xp == 10

    second = client.post(
        "/api/community/entries/ce_1/play", json={"selected_index": 1}, headers=learner
    )
    assert second.json()["xp_awarded"] == 0
    assert second.json()["already_credited"] is True
    assert db.get(User, learner_id).xp == 10

    # 作者自己答自己的题不加 XP
    author_user_id, author = claim(client, "author-self")
    db.add(
        CommunityEntry(
            id="ce_self",
            author_id=author_user_id,
            title="作者自测题",
            category="PROTOCOL",
            difficulty=1,
            question="作者自答是否加分？",
            options=["会", "不会"],
            answer_index=1,
            status="PUBLISHED",
            published_at=utcnow(),
        )
    )
    db.commit()
    self_play = client.post(
        "/api/community/entries/ce_self/play", json={"selected_index": 1}, headers=author
    )
    assert self_play.json()["correct"] is True
    assert self_play.json()["xp_awarded"] == 0
    assert db.get(User, author_user_id).xp == 0

    # 未发布条目：非作者不可见，作者可见但不可作答
    make_entry(db, entry_id="ce_pending", status="PENDING")
    assert (
        client.post(
            "/api/community/entries/ce_pending/play", json={"selected_index": 1}, headers=learner
        ).status_code
        == 404
    )
    _, owner = claim_existing(client, "u_1", "tester")
    assert (
        client.post(
            "/api/community/entries/ce_pending/play", json={"selected_index": 1}, headers=owner
        ).status_code
        == 409
    )

    # 选项越界
    out_of_range = client.post(
        "/api/community/entries/ce_1/play", json={"selected_index": 5}, headers=learner
    )
    assert out_of_range.status_code == 422


def test_like_toggles(client, seeded, db):
    make_entry(db)
    _, learner = claim(client, "learner1")

    liked = client.post("/api/community/entries/ce_1/like", headers=learner)
    assert liked.status_code == 200
    assert liked.json() == {"entry_id": "ce_1", "liked": True, "like_count": 1}

    unliked = client.post("/api/community/entries/ce_1/like", headers=learner)
    assert unliked.json()["liked"] is False
    assert unliked.json()["like_count"] == 0

    anonymous = client.post("/api/community/entries/ce_1/like")
    assert anonymous.status_code == 401


def test_reports_auto_remove_and_admin_actions(client, seeded, db, admin):
    make_entry(db)
    _, admin_headers = admin
    _, reporter_one = claim(client, "reporter1")
    _, reporter_two = claim(client, "reporter2")
    _, reporter_three = claim(client, "reporter3")

    # 不能举报自己的条目（ce_1 的作者是 u_1）
    _, owner = claim_existing(client, "u_1", "tester")
    self_report = client.post(
        "/api/community/entries/ce_1/reports", json={"reason": "SPAM"}, headers=owner
    )
    assert self_report.status_code == 422

    # 带上无效令牌按 401 处理，不静默降级
    assert (
        client.post(
            "/api/community/entries/ce_1/reports",
            json={"reason": "SPAM"},
            headers={"Authorization": "Bearer invalid"},
        ).status_code
        == 401
    )

    first = client.post(
        "/api/community/entries/ce_1/reports",
        json={"reason": "WRONG_ANSWER", "detail": "答案与题干矛盾"},
        headers=reporter_one,
    )
    assert first.status_code == 201
    duplicate = client.post(
        "/api/community/entries/ce_1/reports", json={"reason": "SPAM"}, headers=reporter_one
    )
    assert duplicate.status_code == 409

    client.post("/api/community/entries/ce_1/reports", json={"reason": "SPAM"}, headers=reporter_two)
    assert db.get(CommunityEntry, "ce_1").status == "PUBLISHED"

    third = client.post(
        "/api/community/entries/ce_1/reports", json={"reason": "COPYRIGHT"}, headers=reporter_three
    )
    assert third.status_code == 201
    entry = db.get(CommunityEntry, "ce_1")
    assert entry.status == "REMOVED"
    assert "自动下架" in (entry.review_note or "")

    # 已下架条目不能再被举报
    _, reporter_four = claim(client, "reporter4")
    assert (
        client.post(
            "/api/community/entries/ce_1/reports", json={"reason": "SPAM"}, headers=reporter_four
        ).status_code
        == 409
    )

    # 管理员可驳回举报
    open_reports = client.get("/api/community/reports", headers=admin_headers)
    assert open_reports.status_code == 200
    assert len(open_reports.json()) == 3
    report_id = open_reports.json()[0]["id"]
    dismissed = client.post(
        f"/api/community/reports/{report_id}/action", json={"action": "dismiss"}, headers=admin_headers
    )
    assert dismissed.status_code == 200
    assert dismissed.json()["status"] == "DISMISSED"
    assert (
        client.post(
            f"/api/community/reports/{report_id}/action",
            json={"action": "dismiss"},
            headers=admin_headers,
        ).status_code
        == 409
    )
    assert db.get(CommunityReport, report_id).status == "DISMISSED"


def test_admin_remove_report_takes_entry_offline(client, seeded, db, admin):
    make_entry(db)
    _, admin_headers = admin
    _, reporter = claim(client, "reporter1")

    created = client.post(
        "/api/community/entries/ce_1/reports", json={"reason": "SPAM"}, headers=reporter
    )
    report_id = created.json()["id"]

    resolved = client.post(
        f"/api/community/reports/{report_id}/action", json={"action": "remove"}, headers=admin_headers
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "RESOLVED"
    entry = db.get(CommunityEntry, "ce_1")
    assert entry.status == "REMOVED"
    assert entry.review_note == "管理员核实后下架"
    assert client.get("/api/community/entries").json() == []


def test_leaderboard_excludes_author_self_play(client, seeded, db):
    make_entry(db, entry_id="ce_1")
    make_entry(db, entry_id="ce_2")
    _, learner = claim(client, "learner1")

    client.post("/api/community/entries/ce_1/play", json={"selected_index": 1}, headers=learner)
    client.post("/api/community/entries/ce_2/play", json={"selected_index": 1}, headers=learner)

    # u_1 是两条题目的作者，自答不计入排行
    db.add(
        CommunityEntry(
            id="ce_own",
            author_id="u_1",
            title="作者自答不计分",
            category="PROTOCOL",
            difficulty=1,
            question="自答是否进榜？",
            options=["是", "否"],
            answer_index=1,
            status="PUBLISHED",
            published_at=utcnow(),
        )
    )
    db.commit()
    _, seeded_user = claim_existing(client, "u_1", "tester")
    client.post("/api/community/entries/ce_own/play", json={"selected_index": 1}, headers=seeded_user)

    rows = client.get("/api/community/leaderboard").json()
    assert [row["username"] for row in rows] == ["learner1"]
    assert rows[0]["correct_count"] == 2


def claim_existing(client, user_id: str, username: str) -> tuple[str, dict[str, str]]:
    response = client.post("/api/auth/claim", json={"user_id": user_id, "username": username})
    assert response.status_code == 201, response.text
    data = response.json()
    assert data["user"]["id"] == user_id
    return user_id, {"Authorization": f"Bearer {data['token']}"}


def test_permissions_and_validation(client, seeded, db):
    _, author = claim(client, "author1")
    _, other = claim(client, "other1")

    assert client.post("/api/community/entries", json=ENTRY_PAYLOAD).status_code == 401
    assert client.get("/api/community/entries/mine").status_code == 401
    assert client.get("/api/community/entries/missing").status_code == 404

    created = client.post("/api/community/entries", json=ENTRY_PAYLOAD, headers=author)
    entry_id = created.json()["id"]

    # 非作者不能编辑/下架
    assert (
        client.put(f"/api/community/entries/{entry_id}", json=ENTRY_PAYLOAD, headers=other).status_code
        == 403
    )
    assert client.delete(f"/api/community/entries/{entry_id}", headers=other).status_code == 403

    # 作者软下架
    removed = client.delete(f"/api/community/entries/{entry_id}", headers=author)
    assert removed.status_code == 200
    assert removed.json()["status"] == "REMOVED"

    # 选项重复 / answer_index 越界
    duplicated = client.post(
        "/api/community/entries",
        json={**ENTRY_PAYLOAD, "options": ["A", "A"]},
        headers=author,
    )
    assert duplicated.status_code == 422
    bad_answer = client.post(
        "/api/community/entries",
        json={**ENTRY_PAYLOAD, "answer_index": 4},
        headers=author,
    )
    assert bad_answer.status_code == 422
