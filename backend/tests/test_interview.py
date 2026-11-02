from datetime import timedelta
import json

import pytest

from app.models import InterviewQuestion, InterviewSession, KnowledgeNode, User
from app.models.knowledge import utcnow


@pytest.fixture()
def interview_seed(db):
    db.add(User(id="u_i", username="candidate", xp=0))
    db.add(
        KnowledgeNode(
            id="kn_i",
            node_key="hardware/motor/brushless",
            title="无刷电机",
            category="HARDWARE",
            difficulty=2,
            content_markdown="无刷电机靠霍尔传感器判断转子位置。",
            source_url="https://docs.px4.io/main/en/",
            status="PUBLISHED",
        )
    )
    db.add(
        InterviewQuestion(
            id="iq_t1",
            node_id="kn_i",
            job_role="FLIGHT_CONTROL_ENGINEER",
            dimension="KNOWLEDGE",
            difficulty=2,
            question="简述无刷电机的换相原理。",
            reference_answer="霍尔传感器检测转子位置，电调按顺序切换三相电流。",
            rubric_keywords=["霍尔", "换相", "PWM"],
            follow_up_seeds=["没有霍尔传感器时靠什么判断转子位置？"],
        )
    )
    db.add(
        InterviewQuestion(
            id="iq_t2",
            node_id="kn_i",
            job_role="FLIGHT_CONTROL_ENGINEER",
            dimension="TROUBLESHOOTING",
            difficulty=5,
            question="串口没有数据，怎么排查？",
            reference_answer="先查交叉接线，再核对波特率，最后看端口占用。",
            rubric_keywords=["交叉", "波特率", "占用"],
            follow_up_seeds=["回环测试能证明什么？"],
        )
    )
    db.commit()
    return db


def _create(client, count=1):
    response = client.post(
        "/api/interview/sessions",
        json={"user_id": "u_i", "job_role": "FLIGHT_CONTROL_ENGINEER", "question_count": count},
    )
    assert response.status_code == 201
    return response.json()


def test_short_answer_is_scored_and_triggers_follow_up(client, interview_seed):
    session = _create(client)
    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer", json={"answer": "不知道"}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["turn_index"] == 0
    assert body["status"] == "IN_PROGRESS"
    assert body["pending_follow_up"] == "没有霍尔传感器时靠什么判断转子位置？"
    turn = body["turns"][0]
    assert turn["score"] is not None and turn["score"] <= 40
    assert turn["hits"] == []
    assert turn["misses"] == ["霍尔", "换相", "PWM"]
    assert turn["follow_up"] == body["pending_follow_up"]
    assert "未命中" in turn["feedback"]


def test_follow_up_answer_merges_and_finishes_session(client, interview_seed):
    session = _create(client)
    client.post(f"/api/interview/sessions/{session['id']}/answer", json={"answer": "不知道"})

    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "霍尔传感器检测转子位置后，按顺序换相，PWM 控制占空比。"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "FINISHED"
    assert body["turn_index"] == 1
    assert body["pending_follow_up"] is None
    assert len(body["turns"]) == 1
    turn = body["turns"][0]
    assert turn["follow_up_answers"] == ["霍尔传感器检测转子位置后，按顺序换相，PWM 控制占空比。"]
    assert set(turn["hits"]) == {"霍尔", "换相", "PWM"}
    assert 60 <= turn["score"] <= 70
    assert body["total_score"] == turn["score"]
    assert body["turns"][0]["misses"] == []


def test_report_exposes_hits_sources_and_grade(client, interview_seed):
    session = _create(client)
    client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "先确认霍尔传感器位置，再按顺序换相，最后用 PWM 调节占空比。"},
    )

    response = client.get(f"/api/interview/sessions/{session['id']}/report")

    assert response.status_code == 200
    report = response.json()
    assert report["sessionId"] == session["id"]
    assert report["totalScore"] == 70
    assert report["grade"] == "良好"
    assert set(report["dimensions"]) == {"knowledge", "logic", "expression", "depth"}
    assert report["degraded"] is True
    assert report["scoringMode"] == "rule"
    question = report["perQuestion"][0]
    assert question["questionId"] == "iq_t1"
    assert set(question["hits"]) == {"霍尔", "换相", "PWM"}
    assert question["misses"] == []
    assert question["sources"] == ["https://docs.px4.io/main/en/"]
    assert report["weakNodes"] == []
    assert report["recommendations"] == []


def test_low_score_marks_weak_node_and_recommends_review(client, interview_seed):
    session = _create(client)
    client.post(f"/api/interview/sessions/{session['id']}/answer", json={"answer": "不知道"})
    client.post(f"/api/interview/sessions/{session['id']}/answer", json={"answer": "还是不知道"})
    client.post(f"/api/interview/sessions/{session['id']}/answer", json={"answer": "真的不知道"})

    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()

    assert report["totalScore"] < 60
    assert report["grade"] == "待提升"
    assert len(report["weakNodes"]) == 1
    assert report["weakNodes"][0]["nodeId"] == "kn_i"
    assert report["weakNodes"][0]["title"] == "无刷电机"
    assert report["weakNodes"][0]["category"] == "HARDWARE"
    assert report["recommendations"] == ["复习「无刷电机」，并完成 3 道相关随堂题"]


def test_finish_early_and_conflict_after_finished(client, interview_seed):
    session = _create(client, count=2)
    client.post(f"/api/interview/sessions/{session['id']}/answer", json={"answer": "不知道"})
    # 先跳过追问，直接结束
    finished = client.post(f"/api/interview/sessions/{session['id']}/finish")

    assert finished.status_code == 200
    assert finished.json()["status"] == "FINISHED"
    assert finished.json()["finished_at"] is not None

    assert client.post(f"/api/interview/sessions/{session['id']}/finish").status_code == 409
    assert (
        client.post(
            f"/api/interview/sessions/{session['id']}/answer", json={"answer": "再说一次"}
        ).status_code
        == 409
    )


def test_unknown_session_returns_404(client, interview_seed):
    assert client.get("/api/interview/sessions/is_missing/report").status_code == 404
    assert client.post("/api/interview/sessions/is_missing/finish").status_code == 404


def test_skip_marks_turn_skipped_and_keeps_it_out_of_score(client, interview_seed):
    session = _create(client, count=2)

    response = client.post(f"/api/interview/sessions/{session['id']}/skip")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "IN_PROGRESS"
    assert body["turn_index"] == 1
    assert body["next_question"]["id"] == "iq_t2"
    assert len(body["turns"]) == 1
    turn = body["turns"][0]
    assert turn["status"] == "SKIPPED"
    assert turn["skip_reason"] == "MANUAL"
    assert turn["skipped_at"] is not None
    assert turn["score"] is None
    assert turn["pending"] is False

    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()
    assert report["skippedCount"] == 1
    assert report["skippedQuestions"][0]["questionId"] == "iq_t1"
    assert report["skippedQuestions"][0]["skipReason"] == "MANUAL"
    assert report["perQuestion"] == []
    assert report["totalScore"] == 0


def test_skip_pending_follow_up_advances_without_extra_skip(client, interview_seed):
    session = _create(client, count=2)
    client.post(f"/api/interview/sessions/{session['id']}/answer", json={"answer": "不知道"})

    response = client.post(f"/api/interview/sessions/{session['id']}/skip")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "IN_PROGRESS"
    assert body["turn_index"] == 1
    assert len(body["turns"]) == 1
    turn = body["turns"][0]
    assert turn["status"] == "ANSWERED"
    assert turn["follow_up_skipped"] is True
    assert turn["pending"] is False
    assert turn["follow_up"] is None
    assert body["pending_follow_up"] is None
    assert body["next_question"]["id"] == "iq_t2"

    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()
    assert report["skippedCount"] == 0
    assert report["totalScore"] == turn["score"]


def test_skip_last_question_finishes_session(client, interview_seed):
    session = _create(client, count=1)

    body = client.post(f"/api/interview/sessions/{session['id']}/skip").json()

    assert body["status"] == "FINISHED"
    assert body["finished_at"] is not None
    assert body["next_question"] is None
    assert body["turns"][0]["status"] == "SKIPPED"


def test_abort_keeps_answered_score_and_blocks_further_actions(client, interview_seed):
    session = _create(client, count=2)
    client.post(f"/api/interview/sessions/{session['id']}/answer", json={"answer": "不知道"})
    answered = client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "霍尔传感器检测转子位置后，按顺序换相。"},
    ).json()
    score = answered["turns"][0]["score"]

    response = client.post(f"/api/interview/sessions/{session['id']}/abort")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ABORTED"
    assert body["finished_at"] is not None
    assert body["next_question"] is None
    assert body["total_score"] == score

    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()
    assert report["status"] == "ABORTED"
    assert report["totalScore"] == score
    assert len(report["perQuestion"]) == 1
    assert report["skippedCount"] == 0

    assert client.post(f"/api/interview/sessions/{session['id']}/abort").status_code == 409
    assert (
        client.post(
            f"/api/interview/sessions/{session['id']}/answer", json={"answer": "继续"}
        ).status_code
        == 409
    )
    assert client.post(f"/api/interview/sessions/{session['id']}/skip").status_code == 409


def test_timeout_auto_skip_on_read_and_rejects_late_answer(client, interview_seed, db):
    stale = _create(client, count=2)
    stale_row = db.get(InterviewSession, stale["id"])
    stale_row.created_at = utcnow() - timedelta(minutes=11)
    db.commit()

    body = client.get(f"/api/interview/sessions/{stale['id']}").json()
    assert body["turn_index"] == 1
    assert body["turns"][0]["status"] == "SKIPPED"
    assert body["turns"][0]["skip_reason"] == "TIMEOUT"
    assert body["next_question"]["id"] == "iq_t2"

    late = _create(client, count=2)
    late_row = db.get(InterviewSession, late["id"])
    late_row.created_at = utcnow() - timedelta(minutes=11)
    db.commit()

    response = client.post(
        f"/api/interview/sessions/{late['id']}/answer", json={"answer": "迟到的答案"}
    )
    assert response.status_code == 409

    after = client.get(f"/api/interview/sessions/{late['id']}").json()
    assert after["turn_index"] == 1
    assert after["turns"][0]["skip_reason"] == "TIMEOUT"


def _sse_events(response) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in response.text.split("\n\n"):
        if not block.strip():
            continue
        lines = block.splitlines()
        event = next(line[len("event: ") :] for line in lines if line.startswith("event: "))
        data = json.loads(next(line[len("data: ") :] for line in lines if line.startswith("data: ")))
        events.append((event, data))
    return events


def test_stream_answer_emits_staged_events(client, interview_seed):
    session = _create(client, count=2)

    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer/stream", json={"answer": "不知道"}
    )

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = _sse_events(response)
    assert [name for name, _ in events] == ["start", "evaluation", "session", "done"]
    evaluation = events[1][1]
    assert evaluation["turn"]["score"] is not None
    assert evaluation["turn"]["status"] == "ANSWERED"
    assert evaluation["status"] == "IN_PROGRESS"
    assert events[2][1]["pending_follow_up"] == "没有霍尔传感器时靠什么判断转子位置？"
    assert events[3][1] == {"ok": True}


def test_stream_answer_emits_report_when_session_finishes(client, interview_seed):
    session = _create(client, count=1)
    client.post(f"/api/interview/sessions/{session['id']}/answer", json={"answer": "不知道"})

    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer/stream",
        json={"answer": "霍尔传感器检测转子位置后，按顺序换相，PWM 控制占空比。"},
    )

    events = _sse_events(response)
    assert [name for name, _ in events] == ["start", "evaluation", "session", "report", "done"]
    assert events[1][1]["status"] == "FINISHED"
    report = events[3][1]
    assert report["totalScore"] == events[1][1]["turn"]["score"]
    assert report["skippedCount"] == 0


def test_stream_answer_rejects_aborted_session_before_streaming(client, interview_seed):
    session = _create(client)
    client.post(f"/api/interview/sessions/{session['id']}/abort")

    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer/stream", json={"answer": "继续"}
    )

    assert response.status_code == 409
    assert "中止" in response.json()["detail"]
