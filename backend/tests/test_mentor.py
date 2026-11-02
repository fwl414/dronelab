import pytest
from sqlalchemy import select

from app.core.llm import LLMError, LLMUnavailable
from app.models import ActionLog, KnowledgeNode, User
from app.services.mentor import answer_question

QUESTION = "串口 UART 接线为什么要交叉"


class _FakeClient:
    """只实现 answer_question 需要的 enabled / chat 两个入口。"""

    enabled = True

    def __init__(self, reply: str | None = None, error: Exception | None = None) -> None:
        self.reply = reply
        self.error = error
        self.calls: list[list[dict[str, str]]] = []

    def chat(self, messages, **kwargs):  # noqa: ANN001
        self.calls.append(messages)
        if self.error is not None:
            raise self.error
        return self.reply


def test_mentor_info_lists_published_suggestions(client, seeded):
    response = client.get("/api/ai/mentor")

    assert response.status_code == 200
    data = response.json()
    assert data["llm_enabled"] is False
    assert data["suggestions"] == ["《串口与 FT232RL 转接》讲的是什么？"]


def test_ask_without_llm_returns_knowledge_snippets(client, seeded):
    response = client.post(
        "/api/ai/mentor/ask", json={"question": QUESTION, "user_id": "u_1"}
    )

    assert response.status_code == 200
    data = response.json()
    assert data["mode"] == "retrieval"
    assert data["llm_enabled"] is False
    assert data["low_evidence"] is False
    assert data["citations"][0]["title"] == "串口与 FT232RL 转接"
    assert "交叉" in data["citations"][0]["snippet"]
    assert data["answer"].startswith("当前未接入大模型")
    assert "《串口与 FT232RL 转接》" in data["answer"]

    logs = list(seeded.scalars(select(ActionLog).where(ActionLog.action_type == "MENTOR_ASK")))
    assert len(logs) == 1
    assert logs[0].payload["mode"] == "retrieval"
    assert logs[0].payload["lowEvidence"] is False
    assert logs[0].payload["citationNodeIds"] == ["kn_1"]


def test_irrelevant_question_is_flagged_low_evidence(client, seeded):
    response = client.post(
        "/api/ai/mentor/ask", json={"question": "zzzzz qqqqq", "user_id": "u_1"}
    )

    assert response.status_code == 200
    data = response.json()
    assert data["citations"] == []
    assert data["low_evidence"] is True
    assert data["mode"] == "retrieval"
    assert "没有能支撑" in data["answer"]


def test_weakly_related_node_is_not_cited(client, seeded):
    """问 UART 时只应引用串口节点，弱相关的 GPS 节点不能混进来源列表。"""
    seeded.add(
        KnowledgeNode(
            id="kn_gps",
            node_key="protocol/gps/rtk",
            title="GPS / RTK 天线",
            category="PROTOCOL",
            difficulty=2,
            content_markdown="天线朝上、远离电源线与图传天线，双天线间距越大航向越稳。",
            status="PUBLISHED",
        )
    )
    seeded.commit()

    data = client.post(
        "/api/ai/mentor/ask", json={"question": QUESTION, "user_id": "u_1"}
    ).json()

    assert data["low_evidence"] is False
    assert [citation["title"] for citation in data["citations"]] == ["串口与 FT232RL 转接"]


def test_ask_without_user_does_not_record_log(client, seeded):
    response = client.post("/api/ai/mentor/ask", json={"question": QUESTION})

    assert response.status_code == 200
    assert list(seeded.scalars(select(ActionLog))) == []


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        ({"question": QUESTION, "user_id": "u_x"}, 404),
        ({"question": "   ", "user_id": "u_1"}, 422),
    ],
)
def test_invalid_ask_is_rejected(client, seeded, payload, status):
    response = client.post("/api/ai/mentor/ask", json=payload)

    assert response.status_code == status


def test_llm_answer_uses_retrieved_fragments(seeded):
    fake = _FakeClient(reply="串口必须交叉接线：一端 TX 接另一端 RX [1]。")

    result = answer_question(seeded, QUESTION, client=fake)

    assert result["mode"] == "llm"
    assert result["answer"].startswith("串口必须交叉接线")
    assert result["llm_enabled"] is True
    assert result["citations"][0]["node_id"] == "kn_1"
    # 注入给模型的片段里必须带标题与编号，模型才能引用 [1]
    user_prompt = fake.calls[0][1]["content"]
    assert "[1] 《串口与 FT232RL 转接》" in user_prompt
    assert "学员问题" in user_prompt


@pytest.mark.parametrize(
    "error", [LLMError("boom"), LLMUnavailable("未配置 LLM API Key")]
)
def test_llm_failure_falls_back_to_retrieval(seeded, error):
    fake = _FakeClient(error=error)

    result = answer_question(seeded, QUESTION, client=fake)

    assert result["mode"] == "retrieval"
    assert result["answer"].startswith("当前未接入大模型")
    assert result["citations"]
    # 模型不可用不影响检索结果，但前端仍要知道模型未接入
    assert result["llm_enabled"] is True


def test_empty_llm_reply_falls_back_to_retrieval(seeded):
    fake = _FakeClient(reply="   ")

    result = answer_question(seeded, QUESTION, client=fake)

    assert result["mode"] == "retrieval"


def test_question_is_trimmed_before_answering(client, seeded):
    data = client.post(
        "/api/ai/mentor/ask", json={"question": "  串口 UART 交叉  ", "user_id": "u_1"}
    ).json()

    assert data["question"] == "串口 UART 交叉"


@pytest.mark.parametrize(
    "question",
    [
        "串",  # 少于 2 个字符
        "串" + "口" * 300,  # 超过 300 字符上限
    ],
)
def test_question_length_is_rejected(client, seeded, question):
    response = client.post(
        "/api/ai/mentor/ask", json={"question": question, "user_id": "u_1"}
    )

    assert response.status_code == 422


def test_info_reports_llm_enabled_from_env(client, seeded, monkeypatch):
    monkeypatch.setenv("DFSILS_LLM_API_KEY", "test-key")

    data = client.get("/api/ai/mentor").json()

    assert data["llm_enabled"] is True


def test_info_uses_fallback_suggestions_without_published_nodes(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()

    data = client.get("/api/ai/mentor").json()

    assert data["suggestions"] == [
        "串口 TX/RX 为什么必须交叉？",
        "MAVLink 心跳包有什么用？",
        "mavlink-router 如何把串口数据转发到 UDP 14550？",
    ]


def test_info_limits_suggestions_to_four_nodes(client, seeded):
    for index in range(5):
        seeded.add(
            KnowledgeNode(
                id=f"kn_x{index}",
                node_key=f"extra/{index}",
                title=f"扩展节点 {index}",
                category="CODE",
                difficulty=index,
                content_markdown="补充内容。",
                status="PUBLISHED",
            )
        )
    seeded.commit()

    data = client.get("/api/ai/mentor").json()

    # 已发布节点共 6 个，示例问题最多 4 个，并按难度优先排序
    assert len(data["suggestions"]) == 4
    assert data["suggestions"][0] == "《扩展节点 0》讲的是什么？"
    assert data["suggestions"][1] == "《扩展节点 1》讲的是什么？"
    assert "《扩展节点 3》讲的是什么？" not in data["suggestions"]


def test_citations_are_capped_at_five_and_deduplicated(client, seeded):
    for index in range(7):
        seeded.add(
            KnowledgeNode(
                id=f"kn_c{index}",
                node_key=f"uart/{index}",
                title=f"UART 串口笔记 {index}",
                category="PROTOCOL",
                difficulty=1,
                content_markdown="UART 串口接线必须交叉，并与接收端共地。",
                status="PUBLISHED",
            )
        )
    seeded.commit()

    data = client.post(
        "/api/ai/mentor/ask", json={"question": QUESTION, "user_id": "u_1"}
    ).json()

    node_ids = [citation["node_id"] for citation in data["citations"]]
    assert len(node_ids) == 5
    assert len(set(node_ids)) == 5
    assert all(citation["score"] >= 0.45 for citation in data["citations"])


def test_all_weak_matches_are_flagged_low_evidence(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.add(
        KnowledgeNode(
            id="kn_weak",
            node_key="misc/weak",
            title="无关节点",
            category="CODE",
            difficulty=1,
            content_markdown="接线",
            status="PUBLISHED",
        )
    )
    db.commit()

    data = client.post(
        "/api/ai/mentor/ask", json={"question": "串口 UART 接线 交叉", "user_id": "u_1"}
    ).json()

    # 只命中 1/4 个关键词，达不到 0.45 的依据阈值
    assert data["citations"] == []
    assert data["low_evidence"] is True
    assert "没有能支撑" in data["answer"]


def test_llm_is_skipped_when_evidence_is_low(client, db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.add(
        KnowledgeNode(
            id="kn_weak",
            node_key="misc/weak",
            title="无关节点",
            category="CODE",
            difficulty=1,
            content_markdown="接线",
            status="PUBLISHED",
        )
    )
    db.commit()
    fake = _FakeClient(reply="不该出现的模型回答")

    result = answer_question(db, "串口 UART 接线 交叉", client=fake)

    assert result["mode"] == "retrieval"
    assert result["citations"] == []
    # 依据不足时不调用模型，避免凭空作答
    assert fake.calls == []


def test_llm_prompt_keeps_original_question_and_trims_answer(seeded):
    fake = _FakeClient(reply="  UART 必须交叉 [1]。  \n")

    result = answer_question(seeded, QUESTION, client=fake)

    assert result["answer"] == "UART 必须交叉 [1]。"
    # 检索前会剔除“为什么”等虚词，但交给模型的问题必须是学员原话
    assert "为什么要交叉" in fake.calls[0][1]["content"]


def test_mentor_log_records_session_and_user(client, seeded):
    client.post("/api/ai/mentor/ask", json={"question": QUESTION, "user_id": "u_1"})

    log = seeded.scalars(select(ActionLog)).one()
    assert log.user_id == "u_1"
    assert log.session_id == "s_mentor"
    assert log.payload["question"] == QUESTION
