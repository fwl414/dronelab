import pytest

from app.services.embeddings import (
    EMBED_BATCH_SIZE,
    EmbeddingClient,
    EmbeddingError,
    EmbeddingSettings,
    EmbeddingUnavailable,
)


def _client(**overrides) -> EmbeddingClient:
    settings = EmbeddingSettings(
        api_key="test-key",
        base_url="http://embedding.invalid/v1",
        model="test-model",
        timeout=1.0,
        retries=0,
        **overrides,
    )
    return EmbeddingClient(settings)


def test_embed_normalizes_vectors(monkeypatch):
    client = _client()
    monkeypatch.setattr(client, "_post", lambda texts: [[3.0, 4.0] for _ in texts])

    vectors = client.embed(["a", "b"])

    assert vectors == [(0.6, 0.8), (0.6, 0.8)]


def test_embed_splits_requests_by_batch_size(monkeypatch):
    client = _client()
    calls: list[int] = []

    def _post(texts):  # noqa: ANN001
        calls.append(len(texts))
        return [[1.0, 0.0] for _ in texts]

    monkeypatch.setattr(client, "_post", _post)

    vectors = client.embed([f"t{index}" for index in range(EMBED_BATCH_SIZE + 1)])

    assert len(vectors) == EMBED_BATCH_SIZE + 1
    assert calls == [EMBED_BATCH_SIZE, 1]


def test_embed_without_key_is_unavailable():
    client = EmbeddingClient(EmbeddingSettings(api_key=""))

    with pytest.raises(EmbeddingUnavailable):
        client.embed(["a"])


def test_embed_propagates_http_error(monkeypatch):
    client = _client()

    def _boom(texts):  # noqa: ANN001
        raise EmbeddingError("HTTP 500")

    monkeypatch.setattr(client, "_post", _boom)

    with pytest.raises(EmbeddingError):
        client.embed(["a"])
