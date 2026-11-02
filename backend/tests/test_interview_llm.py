import json
import urllib.error
import urllib.request

import pytest

from app.models import InterviewQuestion, KnowledgeNode, User


class FakeResponse:
    def __init__(self, content: str) -> None:
        self._payload = json.dumps({"choices": [{"message": {"content": content}}]}).encode("utf-8")

    def read(self) -> bytes:
        return self._payload

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *args) -> bool:
        return False


@pytest.fixture()
def llm_seed(db):
    db.add(User(id="u_l", username="candidate", xp=0))
    db.add(
        KnowledgeNode(
            id="kn_l",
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
            id="iq_l1",
            node_id="kn_l",
            job_role="FLIGHT_CONTROL_ENGINEER",
            dimension="KNOWLEDGE",
            difficulty=2,
            question="简述无刷电机的换相原理。",
            reference_answer="霍尔传感器检测转子位置，电调按顺序切换三相电流。",
            rubric_keywords=["霍尔", "换相", "PWM"],
            follow_up_seeds=["没有霍尔传感器时靠什么判断转子位置？"],
        )
    )
    db.commit()
    return db


def _create(client):
    response = client.post(
        "/api/interview/sessions",
        json={"user_id": "u_l", "job_role": "FLIGHT_CONTROL_ENGINEER", "question_count": 1},
    )
    assert response.status_code == 201
    return response.json()


def test_llm_score_is_used_and_report_marks_llm_mode(client, llm_seed, monkeypatch):
    monkeypatch.setenv("DFSILS_LLM_API_KEY", "test-key")
    reply = json.dumps(
        {
            "score": 86,
            "dimensions": {"knowledge": 0.9, "logic": 0.8, "expression": 0.85, "depth": 0.7},
            "hits": ["霍尔", "换相", "PWM"],
            "misses": [],
            "feedback": "覆盖了换相链路，逻辑清楚。",
            "followUp": None,
        }
    )
    monkeypatch.setattr(
        urllib.request, "urlopen", lambda request, timeout: FakeResponse(reply)
    )

    session = _create(client)
    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "霍尔传感器检测转子位置，电调按顺序换相，PWM 调节占空比。"},
    )

    assert response.status_code == 200
    turn = response.json()["turns"][0]
    assert turn["mode"] == "llm"
    assert turn["score"] == 86
    assert turn["hits"] == ["霍尔", "换相", "PWM"]

    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()
    assert report["scoringMode"] == "llm"
    assert report["degraded"] is False
    assert "LLM" in report["scoringNote"]
    assert report["totalScore"] == 86


def test_llm_network_failure_degrades_to_rule(client, llm_seed, monkeypatch):
    monkeypatch.setenv("DFSILS_LLM_API_KEY", "test-key")

    def fake_urlopen(request, timeout):  # noqa: ARG001
        raise urllib.error.URLError("connection refused")

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)

    session = _create(client)
    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "霍尔传感器检测转子位置，电调按顺序换相，PWM 调节占空比。"},
    )

    assert response.status_code == 200
    turn = response.json()["turns"][0]
    assert turn["mode"] == "rule"
    assert 60 <= turn["score"] <= 70

    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()
    assert report["scoringMode"] == "rule"
    assert report["degraded"] is True


def test_llm_invalid_payload_degrades_to_rule(client, llm_seed, monkeypatch):
    monkeypatch.setenv("DFSILS_LLM_API_KEY", "test-key")
    # 缺少 dimensions，属于不合格的评分结果
    reply = json.dumps({"score": 95, "hits": ["霍尔"], "misses": [], "feedback": ""})
    monkeypatch.setattr(
        urllib.request, "urlopen", lambda request, timeout: FakeResponse(reply)
    )

    session = _create(client)
    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "霍尔传感器检测转子位置，电调按顺序换相，PWM 调节占空比。"},
    )

    assert response.status_code == 200
    turn = response.json()["turns"][0]
    assert turn["mode"] == "rule"
    assert turn["score"] <= 70


def test_missing_key_falls_back_to_rule(client, llm_seed):
    session = _create(client)
    response = client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "霍尔传感器检测转子位置，电调按顺序换相，PWM 调节占空比。"},
    )

    turn = response.json()["turns"][0]
    assert turn["mode"] == "rule"
    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()
    assert report["scoringMode"] == "rule"
    assert report["degraded"] is True
