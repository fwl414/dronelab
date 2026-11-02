from sqlalchemy import select

from app.models import ActionLog, User


def test_list_quizzes_hides_answer_index(client, seeded):
    response = client.get("/api/knowledge/kn_1/quizzes")

    assert response.status_code == 200
    quizzes = response.json()
    assert [quiz["id"] for quiz in quizzes] == ["q_110"]
    assert quizzes[0]["options"] == ["线材颜色", "波特率与帧格式", "供电电压", "引脚数量"]
    assert "answer_index" not in quizzes[0]


def test_list_quizzes_rejects_unpublished_node(client, seeded):
    response = client.get("/api/knowledge/kn_hidden/quizzes")

    assert response.status_code == 404
    assert "未发布" in response.json()["detail"]


def test_correct_answer_awards_xp_once(client, seeded):
    response = client.post(
        "/api/quizzes/q_110/attempts",
        json={"user_id": "u_1", "selected_index": 1},
    )

    assert response.status_code == 201
    body = response.json()
    assert body["correct"] is True
    assert body["answer_index"] == 1
    assert body["xp_awarded"] == 10
    assert body["already_credited"] is False
    assert body["explanation"] == "UART 双方波特率必须一致。"

    assert seeded.get(User, "u_1").xp == 10

    log = seeded.scalar(select(ActionLog).where(ActionLog.action_type == "QUIZ_ANSWER"))
    assert log.session_id == "practice"
    assert log.payload["quizId"] == "q_110"
    assert log.payload["nodeId"] == "kn_1"
    assert log.payload["correct"] is True

    again = client.post(
        "/api/quizzes/q_110/attempts",
        json={"user_id": "u_1", "selected_index": 1},
    ).json()

    assert again["correct"] is True
    assert again["xp_awarded"] == 0
    assert again["already_credited"] is True
    seeded.expire_all()
    assert seeded.get(User, "u_1").xp == 10


def test_wrong_answer_reveals_explanation_without_xp(client, seeded):
    response = client.post(
        "/api/quizzes/q_110/attempts",
        json={"user_id": "u_1", "selected_index": 3},
    )

    assert response.status_code == 201
    body = response.json()
    assert body["correct"] is False
    assert body["answer_index"] == 1
    assert body["xp_awarded"] == 0
    assert body["already_credited"] is False
    assert seeded.get(User, "u_1").xp == 0

    # 答错不占用加分机会，之后答对仍可得 XP
    retry = client.post(
        "/api/quizzes/q_110/attempts",
        json={"user_id": "u_1", "selected_index": 1},
    ).json()
    assert retry["xp_awarded"] == 10
    seeded.expire_all()
    assert seeded.get(User, "u_1").xp == 10


def test_selected_index_out_of_range_is_rejected(client, seeded):
    response = client.post(
        "/api/quizzes/q_110/attempts",
        json={"user_id": "u_1", "selected_index": 4},
    )

    assert response.status_code == 422
    assert "超出范围" in response.json()["detail"]


def test_unknown_quiz_or_user_returns_404(client, seeded):
    missing_quiz = client.post(
        "/api/quizzes/q_missing/attempts",
        json={"user_id": "u_1", "selected_index": 0},
    )
    assert missing_quiz.status_code == 404

    missing_user = client.post(
        "/api/quizzes/q_110/attempts",
        json={"user_id": "u_missing", "selected_index": 1},
    )
    assert missing_user.status_code == 404
