from datetime import datetime, timedelta, timezone

import pytest

from app.models import InterviewQuestion, InterviewSession, KnowledgeNode, User


def _turn(question_id: str, score: int, *, low_evidence: bool = False) -> dict:
    return {
        "question_id": question_id,
        "question": f"{question_id} 的题目",
        "answer": "先查线，再核对波特率，最后看端口占用。",
        "score": score,
        "dimensions": {
            "knowledge": score / 100,
            "logic": 0.7,
            "expression": 0.8,
            "depth": 0.6,
        },
        "hits": ["交叉"],
        "misses": ["波特率"],
        "feedback": "还需要补充波特率。",
        "sources": [],
        "evidence": [],
        "low_evidence": low_evidence,
        "follow_up_answers": [],
        "follow_up_count": 0,
        "follow_up": None,
        "pending": False,
        "mode": "rule",
    }


@pytest.fixture()
def stats_seed(db):
    db.add(User(id="u_s", username="stats_tester", xp=0))
    db.add(User(id="u_empty", username="no_history", xp=0))
    db.add(
        KnowledgeNode(
            id="kn_s",
            node_key="interview/stats/serial",
            title="串口排查",
            category="PROTOCOL",
            difficulty=3,
            content_markdown="串口排查顺序。",
            status="PUBLISHED",
        )
    )
    for question_id, difficulty in (("iq_s1", 2), ("iq_s2", 4)):
        db.add(
            InterviewQuestion(
                id=question_id,
                node_id="kn_s",
                job_role="FLIGHT_CONTROL_ENGINEER",
                dimension="TROUBLESHOOTING",
                difficulty=difficulty,
                question=f"{question_id} 的题目",
                reference_answer="参考",
                rubric_keywords=["交叉", "波特率"],
                follow_up_seeds=[],
            )
        )

    base = datetime(2026, 10, 20, 10, 0, tzinfo=timezone.utc)
    db.add(
        InterviewSession(
            id="is_s1",
            user_id="u_s",
            job_role="FLIGHT_CONTROL_ENGINEER",
            status="FINISHED",
            question_ids=["iq_s1"],
            turn_index=1,
            turns=[_turn("iq_s1", 50, low_evidence=True)],
            total_score=50.0,
            created_at=base,
            finished_at=base + timedelta(minutes=10),
        )
    )
    db.add(
        InterviewSession(
            id="is_s2",
            user_id="u_s",
            job_role="FLIGHT_CONTROL_ENGINEER",
            status="FINISHED",
            question_ids=["iq_s2"],
            turn_index=1,
            turns=[_turn("iq_s2", 80)],
            total_score=80.0,
            created_at=base + timedelta(days=1),
            finished_at=base + timedelta(days=1, minutes=10),
        )
    )
    db.add(
        InterviewSession(
            id="is_s3",
            user_id="u_s",
            job_role="FLIGHT_CONTROL_ENGINEER",
            status="IN_PROGRESS",
            question_ids=["iq_s1", "iq_s2"],
            turn_index=0,
            turns=[],
            total_score=0.0,
            created_at=base + timedelta(days=2),
        )
    )
    db.commit()
    return db


def test_history_lists_real_sessions_newest_first(client, stats_seed):
    response = client.get("/api/interview/history?user_id=u_s")

    assert response.status_code == 200
    items = response.json()
    assert [item["id"] for item in items] == ["is_s3", "is_s2", "is_s1"]

    latest = items[0]
    assert latest["status"] == "IN_PROGRESS"
    assert latest["answered"] == 0
    assert latest["total_score"] is None
    assert latest["grade"] is None

    second = items[1]
    assert second["total_score"] == 80
    assert second["grade"] == "良好"
    assert second["scoring_mode"] == "rule"

    oldest = items[2]
    assert oldest["total_score"] == 50
    assert oldest["grade"] == "待提升"
    assert oldest["weak_count"] == 1


def test_stats_aggregates_scores_dimensions_and_weak_nodes(client, stats_seed):
    body = client.get("/api/interview/stats?user_id=u_s").json()

    assert body["total_sessions"] == 3
    assert body["finished_sessions"] == 2
    assert body["in_progress_sessions"] == 1
    assert body["scored_sessions"] == 2
    assert body["average_score"] == 65.0
    assert body["best_score"] == 80
    assert body["latest"]["session_id"] == "is_s2"
    assert [point["session_id"] for point in body["trend"]] == ["is_s1", "is_s2"]
    assert [point["score"] for point in body["trend"]] == [50, 80]

    assert body["dimension_averages"]["knowledge"] == pytest.approx(0.65)
    assert body["dimension_averages"]["logic"] == pytest.approx(0.7)
    assert body["grade_counts"] == {"优秀": 0, "良好": 1, "合格": 0, "待提升": 1}
    assert body["scoring_mode_counts"] == {"rule": 2}
    assert body["low_evidence_total"] == 1

    assert body["weak_nodes"] == [
        {
            "node_id": "kn_s",
            "title": "串口排查",
            "category": "PROTOCOL",
            "score": 50,
            "count": 1,
        }
    ]


def test_stats_does_not_invent_data_for_new_user(client, stats_seed):
    body = client.get("/api/interview/stats?user_id=u_empty").json()

    assert body["total_sessions"] == 0
    assert body["finished_sessions"] == 0
    assert body["scored_sessions"] == 0
    assert body["average_score"] is None
    assert body["best_score"] is None
    assert body["latest"] is None
    assert body["trend"] == []
    assert body["dimension_averages"] is None
    assert body["weak_nodes"] == []
    assert client.get("/api/interview/history?user_id=u_empty").json() == []


def test_unknown_user_is_rejected(client, stats_seed):
    assert client.get("/api/interview/history?user_id=u_missing").status_code == 404
    assert client.get("/api/interview/stats?user_id=u_missing").status_code == 404


def _finished_session(
    session_id: str,
    *,
    created_at: datetime,
    score: int | None,
    user_id: str = "u_s",
) -> InterviewSession:
    return InterviewSession(
        id=session_id,
        user_id=user_id,
        job_role="FLIGHT_CONTROL_ENGINEER",
        status="FINISHED",
        question_ids=["iq_s1"] if score is not None else [],
        turn_index=1,
        turns=[_turn("iq_s1", score)] if score is not None else [],
        total_score=float(score or 0),
        created_at=created_at,
        finished_at=created_at + timedelta(minutes=10),
    )


def test_finished_session_without_scoring_is_not_counted(client, stats_seed):
    db = stats_seed
    base = datetime(2026, 10, 23, 10, 0, tzinfo=timezone.utc)
    db.add(_finished_session("is_s4", created_at=base, score=None))
    db.commit()

    latest = client.get("/api/interview/history?user_id=u_s&limit=1").json()
    assert [item["id"] for item in latest] == ["is_s4"]
    assert latest[0]["total_score"] == 0
    assert latest[0]["grade"] == "待提升"
    assert latest[0]["weak_count"] == 0

    body = client.get("/api/interview/stats?user_id=u_s").json()
    assert body["total_sessions"] == 4
    assert body["finished_sessions"] == 3
    assert body["scored_sessions"] == 2
    assert body["average_score"] == 65.0
    assert len(body["trend"]) == 2
    assert body["low_evidence_total"] == 1

    assert client.get("/api/interview/history?user_id=u_s&limit=0").status_code == 422


def test_repeated_weak_node_is_merged_with_lowest_score(client, stats_seed):
    db = stats_seed
    base = datetime(2026, 10, 24, 10, 0, tzinfo=timezone.utc)
    db.add(_finished_session("is_s5", created_at=base, score=40))
    db.commit()

    body = client.get("/api/interview/stats?user_id=u_s").json()

    assert body["average_score"] == 56.7
    assert body["best_score"] == 80
    assert body["grade_counts"] == {"优秀": 0, "良好": 1, "合格": 0, "待提升": 2}
    assert body["weak_nodes"] == [
        {
            "node_id": "kn_s",
            "title": "串口排查",
            "category": "PROTOCOL",
            "score": 40,
            "count": 2,
        }
    ]


def test_trend_keeps_last_ten_sessions_ascending(client, stats_seed):
    db = stats_seed
    base = datetime(2026, 11, 1, 9, 0, tzinfo=timezone.utc)
    for index in range(12):
        db.add(
            _finished_session(
                f"is_t{index + 1:02d}",
                created_at=base + timedelta(minutes=index),
                score=40 + index,
            )
        )
    db.commit()

    body = client.get("/api/interview/stats?user_id=u_s").json()

    assert len(body["trend"]) == 10
    assert [point["session_id"] for point in body["trend"]] == [
        f"is_t{index:02d}" for index in range(3, 13)
    ]
    scores = [point["score"] for point in body["trend"]]
    assert scores == sorted(scores)
    assert scores[0] == 42
    assert scores[-1] == 51
    assert body["latest"]["session_id"] == "is_t12"
