import pytest
from sqlalchemy import select

from app.models import ActionLog, InterviewSession, KnowledgeNode, Quiz, User


@pytest.fixture()
def boss_seed(db):
    db.add(User(id="u_b", username="boss_tester", xp=0))
    nodes = {
        "kn_hw": ("HARDWARE", 3, "飞控供电"),
        "kn_proto": ("PROTOCOL", 2, "MAVLink 转发"),
        "kn_code": ("CODE", 4, "PX4 参数"),
    }
    for node_id, (category, difficulty, title) in nodes.items():
        db.add(
            KnowledgeNode(
                id=node_id,
                node_key=f"boss/{node_id}",
                title=title,
                category=category,
                difficulty=difficulty,
                content_markdown="Boss 测试节点",
                status="PUBLISHED",
            )
        )
    quizzes = [
        ("q_hw_1", "kn_hw", 0),
        ("q_hw_2", "kn_hw", 1),
        ("q_proto_1", "kn_proto", 2),
        ("q_proto_2", "kn_proto", 3),
        ("q_code_1", "kn_code", 0),
        ("q_code_2", "kn_code", 2),
    ]
    for quiz_id, node_id, answer_index in quizzes:
        db.add(
            Quiz(
                id=quiz_id,
                node_id=node_id,
                question=f"{quiz_id} 的题目",
                options=["A", "B", "C", "D"],
                answer_index=answer_index,
                explanation=f"{quiz_id} 的解析",
            )
        )
    db.commit()
    return db


def _answers(questions: list[dict], *, correct: bool) -> list[dict]:
    return [
        {
            "quiz_id": question["quiz_id"],
            "selected_index": (question["options"].index("A") if correct else 0),
        }
        for question in questions
    ]


def _attempt(client, answers: list[dict], user_id: str = "u_b", boss_id: str = "boss_link_master"):
    return client.post(
        "/api/game/boss/attempt",
        json={"user_id": user_id, "boss_id": boss_id, "answers": answers},
    )


def test_boss_exposes_questions_without_answers(client, boss_seed):
    body = client.get("/api/game/boss?user_id=u_b").json()

    assert body["available"] is True
    assert body["boss"]["pass_line"] == 80
    assert len(body["questions"]) == 6
    categories = [question["category"] for question in body["questions"]]
    assert categories.count("HARDWARE") == 2
    assert categories.count("PROTOCOL") == 2
    assert categories.count("CODE") == 2
    assert body["state"]["defeated"] is False
    assert all("answer_index" not in question for question in body["questions"])


def test_passing_boss_awards_clear_bonus_once(client, boss_seed):
    questions = client.get("/api/game/boss?user_id=u_b").json()["questions"]
    # 选出每题的正确选项
    correct = [
        {"quiz_id": question["quiz_id"], "selected_index": {"q_hw_1": 0, "q_hw_2": 1, "q_proto_1": 2, "q_proto_2": 3, "q_code_1": 0, "q_code_2": 2}[question["quiz_id"]]}
        for question in questions
    ]

    first = _attempt(client, correct).json()
    assert first["score"] == 100
    assert first["passed"] is True
    assert first["first_clear"] is True
    assert first["xp_awarded"] == 6 * 10 + 40
    assert first["bonus_xp"] == 40
    assert first["defeated"] is True
    assert all(detail["correct"] for detail in first["details"])
    assert boss_seed.get(User, "u_b").xp == 100

    repeat = _attempt(client, correct).json()
    assert repeat["passed"] is True
    assert repeat["first_clear"] is False
    assert repeat["xp_awarded"] == 60
    assert repeat["bonus_xp"] == 0
    assert repeat["best_score"] == 100

    boss_seed.expire_all()
    assert boss_seed.get(User, "u_b").xp == 160
    assert client.get("/api/game/boss?user_id=u_b").json()["state"]["attempts"] == 2


def test_failed_boss_attempt_scores_and_keeps_state(client, boss_seed):
    questions = client.get("/api/game/boss?user_id=u_b").json()["questions"]
    answers = {
        "q_hw_1": 0,
        "q_hw_2": 1,
        "q_proto_1": 2,
        "q_proto_2": 3,
        "q_code_1": 0,
        "q_code_2": 2,
    }
    # 每题都选一个错误选项
    wrong = [
        {
            "quiz_id": question["quiz_id"],
            "selected_index": (answers[question["quiz_id"]] + 1) % 4,
        }
        for question in questions
    ]

    body = _attempt(client, wrong).json()

    assert body["score"] == 0
    assert body["passed"] is False
    assert body["defeated"] is False
    assert body["xp_awarded"] == 0
    assert "通关线" in body["feedback"]
    assert body["details"][0]["correct"] is False


def test_boss_rejects_incomplete_or_invalid_answers(client, boss_seed):
    questions = client.get("/api/game/boss?user_id=u_b").json()["questions"]
    assert _attempt(client, [{"quiz_id": questions[0]["quiz_id"], "selected_index": 0}]).status_code == 422

    duplicated = [
        {"quiz_id": questions[0]["quiz_id"], "selected_index": 0},
        {"quiz_id": questions[0]["quiz_id"], "selected_index": 1},
    ]
    assert _attempt(client, duplicated).status_code == 422

    unknown = _answers(questions, correct=True)
    unknown[0]["quiz_id"] = "q_unknown"
    assert _attempt(client, unknown).status_code == 422

    valid = _answers(questions, correct=True)
    assert _attempt(client, valid, boss_id="boss_missing").status_code == 404
    assert _attempt(client, valid, user_id="u_missing").status_code == 404


def test_badges_progress_and_earning(client, boss_seed):
    db = boss_seed

    body = client.get("/api/game/badges?user_id=u_b").json()
    assert body["total"] == 8
    assert body["earned_count"] == 0
    starter = next(badge for badge in body["badges"] if badge["code"] == "quiz_starter")
    assert starter["progress"] == 0
    assert starter["earned"] is False

    # 三个分类各答对一题 + 探索一个部件
    for quiz_id in ("q_hw_1", "q_proto_1", "q_code_1"):
        db.add(
            ActionLog(
                id=f"log_{quiz_id}",
                user_id="u_b",
                session_id="practice",
                action_type="QUIZ_ANSWER",
                payload={"quizId": quiz_id, "correct": True},
            )
        )
    db.add(
        ActionLog(
            id="log_explore",
            user_id="u_b",
            session_id="lab_explore",
            action_type="PART_DISCOVER",
            payload={"nodeId": "kn_hw"},
        )
    )
    db.commit()

    db.expire_all()
    user = db.get(User, "u_b")
    user.xp = 400
    db.commit()

    body = client.get("/api/game/badges?user_id=u_b").json()
    earned = {badge["code"] for badge in body["badges"] if badge["earned"]}
    assert {"first_light", "quiz_starter", "three_lines", "level_five"} <= earned
    assert body["earned_count"] == len(earned)
    assert client.get("/api/game/badges?user_id=u_missing").status_code == 404


def test_badge_from_wiring_and_terminal(client, boss_seed):
    db = boss_seed

    for start, end in (
        ("telem2_tx", "ftdi_rx"),
        ("telem2_rx", "ftdi_tx"),
        ("telem2_gnd", "ftdi_gnd"),
    ):
        response = client.post(
            "/api/game/validate-wiring",
            json={"task_id": "telem2_ftdi", "start_port": start, "end_port": end, "user_id": "u_b"},
        )
        assert response.status_code == 200

    client.post(
        "/api/game/terminal/run",
        json={"user_id": "u_b", "command": "ls /dev/tty*"},
    )

    body = client.get("/api/game/badges?user_id=u_b").json()
    badges = {badge["code"]: badge for badge in body["badges"]}
    assert badges["wiring_master"]["earned"] is True
    assert badges["terminal_operator"]["progress"] == 1
    assert badges["terminal_operator"]["earned"] is False


_ANSWERS = {
    "q_hw_1": 0,
    "q_hw_2": 1,
    "q_proto_1": 2,
    "q_proto_2": 3,
    "q_code_1": 0,
    "q_code_2": 2,
}


def _answers_with(correct_count: int, questions: list[dict]) -> list[dict]:
    """前 correct_count 道选正确项，其余选错误项，用于覆盖通关线边界。"""
    answers = []
    for index, question in enumerate(questions):
        answer = _ANSWERS[question["quiz_id"]]
        if index >= correct_count:
            answer = (answer + 1) % len(question["options"])
        answers.append({"quiz_id": question["quiz_id"], "selected_index": answer})
    return answers


def test_boss_pass_line_boundary(client, boss_seed):
    questions = client.get("/api/game/boss?user_id=u_b").json()["questions"]

    passed = _attempt(client, _answers_with(5, questions)).json()
    assert passed["score"] == 83
    assert passed["correct_count"] == 5
    assert passed["passed"] is True
    assert passed["first_clear"] is True
    assert passed["xp_awarded"] == 5 * 10 + 40
    assert passed["bonus_xp"] == 40

    # 已通关后再次以 4/6 挑战，只拿答对分，不再有通关奖励
    failed = _attempt(client, _answers_with(4, questions)).json()
    assert failed["score"] == 67
    assert failed["passed"] is False
    assert failed["first_clear"] is False
    assert failed["xp_awarded"] == 4 * 10
    assert failed["bonus_xp"] == 0
    assert failed["best_score"] == 83
    assert failed["defeated"] is True


def test_boss_rejects_out_of_range_option(client, boss_seed):
    questions = client.get("/api/game/boss?user_id=u_b").json()["questions"]
    answers = _answers_with(len(questions), questions)
    answers[0]["selected_index"] = len(questions[0]["options"])

    response = _attempt(client, answers)
    assert response.status_code == 422
    assert "超出范围" in response.json()["detail"]


def test_boss_falls_back_to_published_pool(client, seeded):
    """分类题量不足时用其他已发布题补足；未发布节点的题一律不进入 Boss。"""
    body = client.get("/api/game/boss?user_id=u_1").json()

    assert body["available"] is True
    assert len(body["questions"]) == 1
    assert body["questions"][0]["quiz_id"] == "q_110"
    assert body["questions"][0]["category"] == "PROTOCOL"

    result = _attempt(
        client,
        [{"quiz_id": "q_110", "selected_index": 1}],
        user_id="u_1",
    ).json()
    assert result["score"] == 100
    assert result["passed"] is True
    assert result["first_clear"] is True
    assert result["xp_awarded"] == 10 + 40


def test_boss_unavailable_without_published_quizzes(client, db):
    db.add(User(id="u_n", username="no_quiz", xp=0))
    db.add(
        KnowledgeNode(
            id="kn_draft",
            node_key="boss/draft",
            title="未发布节点",
            category="HARDWARE",
            difficulty=3,
            content_markdown="草稿",
            status="PENDING",
        )
    )
    db.add(
        Quiz(
            id="q_draft",
            node_id="kn_draft",
            question="未发布题目",
            options=["A", "B"],
            answer_index=0,
        )
    )
    db.commit()

    body = client.get("/api/game/boss?user_id=u_n").json()
    assert body["available"] is False
    assert body["questions"] == []
    assert "暂无已发布题目" in body["message"]

    response = _attempt(
        client,
        [{"quiz_id": "q_draft", "selected_index": 0}],
        user_id="u_n",
    )
    assert response.status_code == 409


def test_interview_pass_badge_tracks_best_score(client, boss_seed):
    db = boss_seed
    session = InterviewSession(
        id="is_badge",
        user_id="u_b",
        job_role="FLIGHT_CONTROL_ENGINEER",
        status="FINISHED",
        question_ids=[],
        turn_index=0,
        turns=[],
        total_score=69.0,
    )
    db.add(session)
    db.commit()

    badges = {
        badge["code"]: badge
        for badge in client.get("/api/game/badges?user_id=u_b").json()["badges"]
    }
    assert badges["interview_pass"]["target"] == 70
    assert badges["interview_pass"]["progress"] == 69
    assert badges["interview_pass"]["earned"] is False

    session.total_score = 70.0
    db.commit()

    badges = {
        badge["code"]: badge
        for badge in client.get("/api/game/badges?user_id=u_b").json()["badges"]
    }
    assert badges["interview_pass"]["progress"] == 70
    assert badges["interview_pass"]["earned"] is True


def test_boss_slayer_and_level_five_boundaries(client, boss_seed):
    db = boss_seed

    db.add(
        ActionLog(
            id="log_boss_clear",
            user_id="u_b",
            session_id="boss",
            action_type="BOSS_CLEAR",
            payload={"bossId": "boss_link_master", "score": 100, "firstClear": True},
        )
    )
    user = db.get(User, "u_b")
    user.xp = 399
    db.commit()

    badges = {
        badge["code"]: badge
        for badge in client.get("/api/game/badges?user_id=u_b").json()["badges"]
    }
    assert badges["boss_slayer"]["earned"] is True
    assert badges["level_five"]["progress"] == 399
    assert badges["level_five"]["earned"] is False

    user.xp = 400
    db.commit()

    badges = {
        badge["code"]: badge
        for badge in client.get("/api/game/badges?user_id=u_b").json()["badges"]
    }
    assert badges["level_five"]["earned"] is True


def test_terminal_badge_needs_three_tasks(client, boss_seed):
    for command in ("ls /dev/tty*", "systemctl status mavlink-router"):
        client.post("/api/game/terminal/run", json={"user_id": "u_b", "command": command})

    badges = {
        badge["code"]: badge
        for badge in client.get("/api/game/badges?user_id=u_b").json()["badges"]
    }
    assert badges["terminal_operator"]["target"] == 3
    assert badges["terminal_operator"]["progress"] == 2
    assert badges["terminal_operator"]["earned"] is False

    client.post("/api/game/terminal/run", json={"user_id": "u_b", "command": "ss -lunp"})

    badges = {
        badge["code"]: badge
        for badge in client.get("/api/game/badges?user_id=u_b").json()["badges"]
    }
    assert badges["terminal_operator"]["progress"] == 3
    assert badges["terminal_operator"]["earned"] is True


def test_wrong_quiz_answer_does_not_count_toward_badges(client, boss_seed):
    db = boss_seed

    db.add(
        ActionLog(
            id="log_wrong",
            user_id="u_b",
            session_id="practice",
            action_type="QUIZ_ANSWER",
            payload={"quizId": "q_hw_1", "correct": False},
        )
    )
    db.commit()

    badges = {
        badge["code"]: badge
        for badge in client.get("/api/game/badges?user_id=u_b").json()["badges"]
    }
    assert badges["quiz_starter"]["progress"] == 0
    assert badges["three_lines"]["progress"] == 0
