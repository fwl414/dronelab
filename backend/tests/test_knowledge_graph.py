import pytest

from app.models import InterviewQuestion, KnowledgeNode, ReviewTask
from pipeline.store import set_node_anchor


def _pending_node(db, node_id: str = "kn_anchor") -> KnowledgeNode:
    node = KnowledgeNode(
        id=node_id,
        node_key="hardware/motor/anchor",
        title="带锚点的知识点",
        category="HARDWARE",
        difficulty=2,
        content_markdown="内容",
        status="PENDING",
    )
    db.add(node)
    db.add(
        ReviewTask(
            id="rt_anchor",
            node_key=node.node_key,
            node_id=node.id,
            status="PENDING",
        )
    )
    db.commit()
    return node


def test_set_node_anchor_validates_and_clears(db):
    node = _pending_node(db)

    set_node_anchor(db, node.id, {"partId": "motor_01", "x": 0.126, "y": 0.564, "z": 0.2})
    db.commit()

    anchor = db.get(KnowledgeNode, node.id).model_anchor
    assert anchor == {"partId": "motor_01", "x": 0.126, "y": 0.564, "z": 0.2}

    with pytest.raises(ValueError):
        set_node_anchor(db, node.id, {"partId": "motor_01", "x": 0.1, "y": 0.2})
    with pytest.raises(ValueError):
        set_node_anchor(db, node.id, {"partId": "motor_01", "x": "nan", "y": 0.2, "z": 0.3})

    set_node_anchor(db, node.id, None)
    db.commit()
    assert db.get(KnowledgeNode, node.id).model_anchor is None


def test_published_node_rejects_anchor_edit(db):
    node = _pending_node(db, "kn_published")
    db.get(KnowledgeNode, node.id).status = "PUBLISHED"
    db.commit()

    with pytest.raises(ValueError):
        set_node_anchor(db, node.id, {"x": 0, "y": 1, "z": 2})


def test_anchor_api_updates_and_clears(client, db):
    node = _pending_node(db)

    response = client.patch(
        f"/api/pipeline/candidates/{node.id}/anchor",
        json={"anchor": {"partId": "fc_01", "x": 0, "y": 0.56, "z": 0.2}},
    )
    assert response.status_code == 200
    assert response.json()["model_anchor"] == {
        "partId": "fc_01",
        "x": 0.0,
        "y": 0.56,
        "z": 0.2,
    }

    cleared = client.patch(
        f"/api/pipeline/candidates/{node.id}/anchor", json={"anchor": None}
    )
    assert cleared.status_code == 200
    assert cleared.json()["model_anchor"] is None

    assert (
        client.patch(
            "/api/pipeline/candidates/kn_missing/anchor",
            json={"anchor": {"x": 0, "y": 0, "z": 0}},
        ).status_code
        == 404
    )

    # 发布后不允许再改锚点
    client.post(f"/api/pipeline/candidates/{node.id}/approve")
    client.post(f"/api/pipeline/candidates/{node.id}/publish")
    rejected = client.patch(
        f"/api/pipeline/candidates/{node.id}/anchor",
        json={"anchor": {"x": 0, "y": 0, "z": 0}},
    )
    assert rejected.status_code == 409


def test_graph_only_contains_published_nodes(client, seeded, db):
    seeded.get(KnowledgeNode, "kn_1").model_anchor = {
        "partId": "gps_01",
        "x": 0,
        "y": 0.73,
        "z": -0.42,
    }
    db.add(
        InterviewQuestion(
            id="iq_graph",
            node_id="kn_1",
            job_role="FLIGHT_CONTROL_ENGINEER",
            difficulty=2,
            question="UART 为什么要交叉接线？",
            rubric_keywords=["TX", "RX", "交叉"],
        )
    )
    db.commit()

    response = client.get("/api/knowledge/graph")

    assert response.status_code == 200
    graph = response.json()
    assert graph["total"] == 1
    assert graph["anchored"] == 1
    assert graph["groups"] == [{"category": "PROTOCOL", "total": 1, "anchored": 1}]

    node = graph["nodes"][0]
    assert node["id"] == "kn_1"
    assert node["model_anchor"]["partId"] == "gps_01"
    assert node["quiz_ids"] == ["q_110"]
    assert node["interview_question_ids"] == ["iq_graph"]
    assert node["source_url"] is None

    # 未发布节点不进入图谱，也不会带出它的题目
    assert all(item["id"] != "kn_hidden" for item in graph["nodes"])

    code_only = client.get("/api/knowledge/graph?category=CODE").json()
    assert code_only["total"] == 0
    assert code_only["nodes"] == []
