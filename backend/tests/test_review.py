import pytest

from app.models import KnowledgeNode, Quiz, User


@pytest.fixture()
def review_seed(db):
    db.add(User(id="u_r", username="reviewer", xp=0))
    db.add_all(
        [
            KnowledgeNode(
                id="kn_a",
                node_key="hardware/a/first",
                title="第一关",
                category="HARDWARE",
                difficulty=1,
                content_markdown="第一关内容",
                status="PUBLISHED",
            ),
            KnowledgeNode(
                id="kn_b",
                node_key="hardware/b/second",
                title="第二关",
                category="HARDWARE",
                difficulty=2,
                content_markdown="第二关内容",
                status="PUBLISHED",
            ),
            KnowledgeNode(
                id="kn_c",
                node_key="protocol/c/other",
                title="协议首关",
                category="PROTOCOL",
                difficulty=1,
                content_markdown="协议内容",
                status="PUBLISHED",
            ),
        ]
    )
    db.add_all(
        [
            Quiz(
                id="q_a1",
                node_id="kn_a",
                question="第一关第一题",
                options=["错误", "正确"],
                answer_index=1,
                explanation="选第二个。",
            ),
            Quiz(
                id="q_a2",
                node_id="kn_a",
                question="第一关第二题",
                options=["正确", "错误"],
                answer_index=0,
            ),
            Quiz(
                id="q_b1",
                node_id="kn_b",
                question="第二关题目",
                options=["正确", "错误"],
                answer_index=0,
            ),
            Quiz(
                id="q_c1",
                node_id="kn_c",
                question="协议题目",
                options=["正确", "错误"],
                answer_index=0,
            ),
        ]
    )
    db.commit()
    return db


def _answer(client, quiz_id: str, index: int) -> None:
    response = client.post(
        f"/api/quizzes/{quiz_id}/attempts",
        json={"user_id": "u_r", "selected_index": index},
    )
    assert response.status_code == 201


def test_progress_starts_with_first_level_unlocked(client, review_seed):
    response = client.get("/api/progress", params={"user_id": "u_r"})

    assert response.status_code == 200
    progress = {item["node_id"]: item for item in response.json()}
    assert progress["kn_a"]["unlocked"] is True
    assert progress["kn_b"]["unlocked"] is False
    assert progress["kn_c"]["unlocked"] is True
    assert all(item["completed"] is False for item in progress.values())
    assert progress["kn_a"]["quiz_total"] == 2


def test_completing_all_quizzes_unlocks_next_level(client, review_seed):
    _answer(client, "q_a1", 1)
    _answer(client, "q_a2", 0)

    progress = {
        item["node_id"]: item
        for item in client.get("/api/progress", params={"user_id": "u_r"}).json()
    }

    assert progress["kn_a"]["quiz_correct"] == 2
    assert progress["kn_a"]["completed"] is True
    assert progress["kn_a"]["weak"] is False
    assert progress["kn_b"]["unlocked"] is True
    # 其他分类的进度互不影响
    assert progress["kn_c"]["completed"] is False


def test_mistakes_are_tracked_and_marked_mastered(client, review_seed):
    _answer(client, "q_a1", 0)
    _answer(client, "q_a1", 0)

    progress = {
        item["node_id"]: item
        for item in client.get("/api/progress", params={"user_id": "u_r"}).json()
    }
    assert progress["kn_a"]["weak"] is True

    mistakes = client.get("/api/review/mistakes", params={"user_id": "u_r"}).json()
    assert len(mistakes) == 1
    mistake = mistakes[0]
    assert mistake["quiz_id"] == "q_a1"
    assert mistake["node_title"] == "第一关"
    assert mistake["answer_index"] == 1
    assert mistake["wrong_count"] == 2
    assert mistake["mastered"] is False
    assert mistake["explanation"] == "选第二个。"

    _answer(client, "q_a1", 1)

    mastered = client.get("/api/review/mistakes", params={"user_id": "u_r"}).json()
    assert mastered[0]["mastered"] is True

    progress = {
        item["node_id"]: item
        for item in client.get("/api/progress", params={"user_id": "u_r"}).json()
    }
    # 还有一题没答，因此仍未通关，但已不算待巩固
    assert progress["kn_a"]["weak"] is False
    assert progress["kn_a"]["completed"] is False


def test_empty_mistakes_and_unknown_user(client, review_seed):
    assert client.get("/api/review/mistakes", params={"user_id": "u_r"}).json() == []

    missing_progress = client.get("/api/progress", params={"user_id": "u_missing"})
    missing_mistakes = client.get("/api/review/mistakes", params={"user_id": "u_missing"})
    assert missing_progress.status_code == 404
    assert missing_mistakes.status_code == 404


def test_reading_node_without_quizzes_does_not_lock_next_level(client, db):
    """无题节点是纯阅读内容：不计通关，但必须放行到下一关，否则整条路线被锁死。"""
    db.add(User(id="u_read", username="reader", xp=0))
    db.add_all(
        [
            KnowledgeNode(
                id="kn_read",
                node_key="software/read/intro",
                title="纯阅读章节",
                category="CODE",
                difficulty=1,
                content_markdown="只有讲解，没有练习",
                status="PUBLISHED",
            ),
            KnowledgeNode(
                id="kn_after_read",
                node_key="software/after/second",
                title="阅读后的关卡",
                category="CODE",
                difficulty=2,
                content_markdown="有练习",
                status="PUBLISHED",
            ),
            Quiz(
                id="q_after_read",
                node_id="kn_after_read",
                question="题目",
                options=["正确", "错误"],
                answer_index=0,
            ),
        ]
    )
    db.commit()

    progress = {
        item["node_id"]: item
        for item in client.get("/api/progress", params={"user_id": "u_read"}).json()
    }

    assert progress["kn_read"]["quiz_total"] == 0
    assert progress["kn_read"]["completed"] is False
    # 关键断言：阅读节点不阻塞后续关卡
    assert progress["kn_after_read"]["unlocked"] is True
    assert progress["kn_after_read"]["completed"] is False
