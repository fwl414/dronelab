from app.services.knowledge_search import RAG_SCORE_THRESHOLD
from app.services.retrieval_eval import evaluate, load_dataset


def test_retrieval_eval_dataset_shape():
    documents, questions = load_dataset()

    assert 20 <= len(questions) <= 30
    assert len({question.id for question in questions}) == len(questions)
    negatives = [question for question in questions if question.is_negative]
    assert len(negatives) >= 4
    # 期望节点必须来自评测语料，load_dataset 会在此前抛出 ValueError
    known_keys = {document.node_key for document in documents}
    assert all(key in known_keys for question in questions for key in question.expected_node_keys)


def test_retrieval_eval_meets_baseline():
    """检索质量回归基线：重排或 embedding 改动不应让指标明显下滑。"""
    documents, questions = load_dataset()
    summary = evaluate(documents, questions, threshold=RAG_SCORE_THRESHOLD)

    assert summary.total == len(questions)
    assert summary.recall_at_3 >= 0.85
    assert summary.recall_at_5 >= 0.90
    assert summary.mrr >= 0.75
    assert summary.negative_accuracy >= 0.75
    assert summary.rag_modes == ("hybrid",)
