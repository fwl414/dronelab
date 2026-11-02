import pytest

from app.models import InterviewQuestion, KnowledgeNode, User
from app.services.embeddings import EmbeddingClient, EmbeddingError
from app.services.knowledge_search import search_knowledge_with_mode


@pytest.fixture()
def rag_seed(db):
    db.add(User(id="u_rag", username="rag-candidate", xp=0))
    db.add(
        KnowledgeNode(
            id="kn_motor",
            node_key="hardware/motor/esc",
            title="无刷电机与电调",
            category="HARDWARE",
            difficulty=3,
            content_markdown=(
                "无刷电机依靠霍尔传感器判断转子位置。\n\n"
                "电调按顺序切换三相电流完成换相，PWM 占空比决定转速。"
            ),
            source_url="https://docs.px4.io/main/en/",
            status="PUBLISHED",
        )
    )
    db.add(
        KnowledgeNode(
            id="kn_draft",
            node_key="protocol/mavlink/draft",
            title="MAVLink 草稿",
            category="PROTOCOL",
            difficulty=2,
            content_markdown="MAVLink 心跳包包含系统 ID。",
            status="PENDING",
        )
    )
    db.add(
        InterviewQuestion(
            id="iq_rag",
            node_id="kn_motor",
            job_role="FLIGHT_CONTROL_ENGINEER",
            dimension="KNOWLEDGE",
            difficulty=3,
            question="简述无刷电机的换相原理。",
            reference_answer="霍尔传感器检测转子位置，电调按顺序切换三相电流。",
            rubric_keywords=["霍尔传感器", "换相", "PWM"],
            follow_up_seeds=["没有霍尔传感器时如何判断转子位置？"],
        )
    )
    db.commit()
    return db


def test_search_returns_published_hit_with_snippet(client, rag_seed):
    response = client.get("/api/knowledge/search", params={"q": "霍尔传感器"})

    assert response.status_code == 200
    body = response.json()
    assert body["rag_mode"] == "hybrid"
    assert body["total"] == 1
    hit = body["hits"][0]
    assert hit["node_id"] == "kn_motor"
    assert "霍尔传感器" in hit["snippet"]
    assert hit["source_url"] == "https://docs.px4.io/main/en/"
    assert 0 < hit["score"] <= 1


def test_search_excludes_pending_nodes(client, rag_seed):
    response = client.get("/api/knowledge/search", params={"q": "MAVLink 心跳包"})

    assert response.status_code == 200
    assert response.json()["total"] == 0


def test_search_requires_non_empty_query(client, rag_seed):
    assert client.get("/api/knowledge/search", params={"q": ""}).status_code == 422


def test_interview_answer_attaches_rag_evidence(client, rag_seed):
    session = client.post(
        "/api/interview/sessions",
        json={"user_id": "u_rag", "job_role": "FLIGHT_CONTROL_ENGINEER", "question_count": 1},
    ).json()
    answer = client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "霍尔传感器检测转子位置，电调按顺序换相，并用 PWM 控制占空比。"},
    ).json()

    turn = answer["turns"][0]
    assert turn["evidence"], "应召回已发布知识的原文片段"
    evidence = turn["evidence"][0]
    assert evidence["node_id"] == "kn_motor"
    assert evidence["score"] >= 0.45
    assert turn["rag_mode"] == "hybrid"
    assert turn["low_evidence"] is False
    assert "https://docs.px4.io/main/en/" in turn["sources"]

    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()
    assert report["ragMode"] == "hybrid"
    assert report["lowEvidenceCount"] == 0
    assert report["perQuestion"][0]["evidence"]


def test_search_hit_exposes_section_offsets_and_citation(client, db):
    content = (
        "# 电机基础\n\n"
        "## 换相\n\n"
        "霍尔传感器检测转子位置，电调按顺序切换三相电流。\n\n"
        "## 调速\n\n"
        "PWM 占空比决定平均电压，从而决定转速。"
    )
    db.add(
        KnowledgeNode(
            id="kn_section",
            node_key="hardware/motor/section",
            title="电机章节笔记",
            category="HARDWARE",
            difficulty=2,
            content_markdown=content,
            status="PUBLISHED",
        )
    )
    db.commit()

    body = client.get("/api/knowledge/search", params={"q": "霍尔传感器"}).json()
    hit = body["hits"][0]
    assert hit["section"] == "换相"
    assert hit["chunk_id"].startswith("ck_")
    assert hit["quote"]
    assert "霍尔传感器" in content[hit["offset_start"] : hit["offset_end"]]

    citation = client.get(f"/api/knowledge/citations/{hit['chunk_id']}").json()
    assert citation["node_id"] == "kn_section"
    assert citation["node_key"] == "hardware/motor/section"
    assert citation["section"] == "换相"
    assert citation["offset_start"] == hit["offset_start"]
    assert "霍尔传感器" in citation["context"]
    assert citation["permalink"].endswith(hit["chunk_id"])

    assert client.get("/api/knowledge/citations/ck_missing").status_code == 404


def test_chunk_selection_prefers_query_dense_fragment(client, db):
    filler = "无关内容" * 220
    db.add(
        KnowledgeNode(
            id="kn_dense",
            node_key="hardware/motor/dense",
            title="密度排序笔记",
            category="HARDWARE",
            difficulty=2,
            content_markdown=f"{filler}\n\n{'霍尔传感器判断转子位置。' * 20}",
            status="PUBLISHED",
        )
    )
    db.commit()

    hit = client.get("/api/knowledge/search", params={"q": "霍尔传感器"}).json()["hits"][0]
    # 同一节点只保留重排分最高的片段：命中词密集的后半段应胜出
    assert hit["offset_start"] > len(filler)
    assert "霍尔传感器" in hit["snippet"]
    assert 0 < hit["rerank_score"] <= 1


def test_search_marks_embedding_mode_when_client_is_available(client, rag_seed):
    class _FakeEmbedder:
        enabled = True
        model = "fake"

        def embed(self, texts):
            return [(1.0, 0.0) for _ in texts]

    hits, mode = search_knowledge_with_mode(
        rag_seed, "霍尔传感器", embedder=_FakeEmbedder()
    )

    assert mode == "hybrid+embedding"
    assert hits[0]["node_id"] == "kn_motor"


def test_search_falls_back_to_local_when_embedding_fails(client, rag_seed, monkeypatch):
    monkeypatch.setenv("DFSILS_EMBEDDING_API_KEY", "test-key")

    def _boom(self, texts):  # noqa: ANN001
        raise EmbeddingError("embedding down")

    monkeypatch.setattr(EmbeddingClient, "_post", _boom)

    body = client.get("/api/knowledge/search", params={"q": "霍尔传感器"}).json()

    # 外部服务失败时仍要返回词法召回结果，并如实标注为本地混合检索
    assert body["rag_mode"] == "hybrid"
    assert body["hits"][0]["node_id"] == "kn_motor"


def test_interview_marks_low_evidence_when_nothing_matches(client, rag_seed):
    session = client.post(
        "/api/interview/sessions",
        json={"user_id": "u_rag", "job_role": "FLIGHT_CONTROL_ENGINEER", "question_count": 1},
    ).json()
    answer = client.post(
        f"/api/interview/sessions/{session['id']}/answer",
        json={"answer": "我认为区块链共识机制需要节点投票，和本题无关。"},
    ).json()

    turn = answer["turns"][0]
    assert turn["evidence"] == []
    assert turn["low_evidence"] is True
    assert "置信度较低" in turn["feedback"]

    report = client.get(f"/api/interview/sessions/{session['id']}/report").json()
    assert report["lowEvidenceCount"] == 1
    assert report["perQuestion"][0]["lowEvidence"] is True
