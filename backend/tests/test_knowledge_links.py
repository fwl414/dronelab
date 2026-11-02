"""知识库现象 ↔ 原因 ↔ 处置 双向链接。"""

import pytest

from app.models import KnowledgeLink, KnowledgeNode
from app.seed import SEED_LINKS, SEED_NODES
from app.services.knowledge_links import resolve_links


def _node(node_id: str, title: str, *, status: str = "PUBLISHED") -> KnowledgeNode:
    return KnowledgeNode(
        id=node_id,
        node_key=f"troubleshoot/test/{node_id}",
        title=title,
        category="PROTOCOL",
        difficulty=2,
        content_markdown="测试内容。",
        status=status,
    )


@pytest.fixture()
def chain(db):
    """现象 → 两个原因 → 各自处置。"""
    db.add_all(
        [
            _node("sym", "现象：串口没数据"),
            _node("cause_a", "原因：TX/RX 未交叉"),
            _node("cause_b", "原因：波特率不匹配"),
            _node("act_a", "处置：对调 TX/RX"),
            _node("act_b", "处置：统一波特率"),
        ]
    )
    db.add_all(
        [
            KnowledgeLink(id="l1", from_id="sym", to_id="cause_a", relation="SYMPTOM_CAUSE"),
            KnowledgeLink(id="l2", from_id="sym", to_id="cause_b", relation="SYMPTOM_CAUSE"),
            KnowledgeLink(id="l3", from_id="cause_a", to_id="act_a", relation="CAUSE_ACTION"),
            KnowledgeLink(id="l4", from_id="cause_b", to_id="act_b", relation="CAUSE_ACTION"),
        ]
    )
    db.commit()
    return db


def test_symptom_expands_to_causes_and_actions(chain):
    data = resolve_links(chain, "sym")

    assert data is not None
    assert data["roles"] == ["SYMPTOM"]
    assert [item["id"] for item in data["causes"]] == ["cause_a", "cause_b"]
    assert all(item["hops"] == 1 for item in data["causes"])
    # 处置是两跳（现象 → 原因 → 处置），必须标注为间接
    assert [item["id"] for item in data["actions"]] == ["act_a", "act_b"]
    assert all(item["hops"] == 2 for item in data["actions"])
    assert data["symptoms"] == []


def test_cause_sees_symptoms_and_actions(chain):
    data = resolve_links(chain, "cause_a")

    assert data["roles"] == ["CAUSE"]
    assert [item["id"] for item in data["symptoms"]] == ["sym"]
    assert [item["id"] for item in data["actions"]] == ["act_a"]
    # 同一个原因不会出现在自己的 cause 列表里
    assert data["causes"] == []


def test_action_sees_cause_and_symptom(chain):
    data = resolve_links(chain, "act_a")

    assert data["roles"] == ["ACTION"]
    assert [item["id"] for item in data["causes"]] == ["cause_a"]
    assert [item["id"] for item in data["symptoms"]] == ["sym"]
    assert data["symptoms"][0]["hops"] == 2
    assert data["actions"] == []


def test_node_without_links_returns_empty_groups(chain):
    chain.add(_node("lonely", "孤立节点"))
    chain.commit()

    data = resolve_links(chain, "lonely")

    assert data == {
        "node_id": "lonely",
        "roles": [],
        "symptoms": [],
        "causes": [],
        "actions": [],
    }


def test_unpublished_neighbor_is_hidden(chain):
    chain.add(_node("act_hidden", "处置：未发布", status="PENDING"))
    chain.add(
        KnowledgeLink(id="l5", from_id="cause_a", to_id="act_hidden", relation="CAUSE_ACTION")
    )
    chain.commit()

    data = resolve_links(chain, "sym")

    assert [item["id"] for item in data["actions"]] == ["act_a", "act_b"]
    # 未发布的处置节点被过滤，链路不会露出半截
    assert "act_hidden" not in {item["id"] for item in data["actions"]}


def test_unpublished_node_itself_returns_none(chain):
    chain.add(_node("hidden", "未发布节点", status="PENDING"))
    chain.commit()

    assert resolve_links(chain, "hidden") is None
    assert resolve_links(chain, "no_such_node") is None


def test_links_endpoint_returns_grouped_nodes(client, seeded):
    seeded.add_all(
        [
            KnowledgeNode(
                id="sym_1",
                node_key="troubleshoot/serial/no-data",
                title="现象：串口能打开但收不到数据",
                category="PROTOCOL",
                difficulty=2,
                content_markdown="现象描述。",
                status="PUBLISHED",
            ),
            KnowledgeNode(
                id="cause_1",
                node_key="troubleshoot/serial/not-crossed",
                title="原因：TX/RX 未交叉",
                category="PROTOCOL",
                difficulty=2,
                content_markdown="原因说明。",
                status="PUBLISHED",
            ),
            KnowledgeLink(id="l1", from_id="sym_1", to_id="cause_1", relation="SYMPTOM_CAUSE"),
        ]
    )
    seeded.commit()

    response = client.get("/api/knowledge/sym_1/links")

    assert response.status_code == 200
    data = response.json()
    assert data["node_id"] == "sym_1"
    assert data["roles"] == ["SYMPTOM"]
    assert data["causes"] == [
        {
            "id": "cause_1",
            "title": "原因：TX/RX 未交叉",
            "category": "PROTOCOL",
            "difficulty": 2,
            "hops": 1,
        }
    ]


@pytest.mark.parametrize("node_id", ["nope", "kn_hidden"])
def test_links_endpoint_rejects_unknown_or_unpublished(client, seeded, node_id):
    response = client.get(f"/api/knowledge/{node_id}/links")

    assert response.status_code == 404


def test_seed_links_reference_seed_nodes_only():
    node_ids = {spec["id"] for spec in SEED_NODES}

    assert len(SEED_LINKS) == len({link["id"] for link in SEED_LINKS})
    for link in SEED_LINKS:
        assert link["relation"] in {"SYMPTOM_CAUSE", "CAUSE_ACTION"}
        assert link["from_id"] in node_ids
        assert link["to_id"] in node_ids
