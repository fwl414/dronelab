from fastapi import HTTPException

from app.core.config import get_settings
from app.core.security import create_token, hash_device_key, require_admin
from app.models import User, UserCredential


def _claim(client, **payload):
    return client.post("/api/auth/claim", json=payload)


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_claim_creates_user_and_credentials(client, db):
    resp = _claim(client, username="newbie")

    assert resp.status_code == 201
    body = resp.json()
    assert body["user"]["username"] == "newbie"
    assert body["user"]["role"] == "LEARNER"
    assert body["device_key"]
    assert body["expires_in"] == 72 * 3600

    credential = db.get(UserCredential, body["user"]["id"])
    assert credential is not None
    assert credential.device_key_hash == hash_device_key(body["device_key"])
    assert credential.device_key_hash != body["device_key"]


def test_claim_existing_user_and_reject_second_claim(client, seeded):
    first = _claim(client, username="tester")

    assert first.status_code == 201
    assert first.json()["user"]["id"] == "u_1"

    second = _claim(client, username="tester")
    assert second.status_code == 409
    assert "已完成认领" in second.json()["detail"]


def test_claim_by_user_id_mismatch(client, seeded):
    mismatch = _claim(client, user_id="u_1", username="another")
    assert mismatch.status_code == 409

    missing = _claim(client, user_id="u_missing", username="tester")
    assert missing.status_code == 404


def test_token_exchange_and_me(client, seeded):
    claim = _claim(client, username="tester").json()

    ok = client.post(
        "/api/auth/token",
        json={"user_id": claim["user"]["id"], "device_key": claim["device_key"]},
    )
    assert ok.status_code == 200
    token = ok.json()["token"]
    assert ok.json()["device_key"] is None

    me = client.get("/api/auth/me", headers=_auth_header(token))
    assert me.status_code == 200
    assert me.json()["user"]["username"] == "tester"
    assert me.json()["has_credential"] is True
    assert me.json()["credential_created_at"] is not None

    wrong_key = client.post(
        "/api/auth/token",
        json={"user_id": claim["user"]["id"], "device_key": "x" * 43},
    )
    assert wrong_key.status_code == 401

    unknown_user = client.post(
        "/api/auth/token",
        json={"user_id": "u_missing", "device_key": claim["device_key"]},
    )
    assert unknown_user.status_code == 401


def test_me_rejects_missing_tampered_and_expired_tokens(client, seeded):
    no_token = client.get("/api/auth/me")
    assert no_token.status_code == 401
    assert no_token.headers["www-authenticate"] == "Bearer"

    claim = _claim(client, username="tester").json()
    body, signature = claim["token"].split(".", 1)

    tampered = client.get("/api/auth/me", headers=_auth_header(f"{body}x.{signature}"))
    assert tampered.status_code == 401
    assert "签名无效" in tampered.json()["detail"]

    expired_token, _ = create_token(claim["user"]["id"], "LEARNER", ttl_seconds=-10)
    expired = client.get("/api/auth/me", headers=_auth_header(expired_token))
    assert expired.status_code == 401
    assert "已过期" in expired.json()["detail"]


def test_env_admin_username_promotes_role(client, seeded, monkeypatch):
    monkeypatch.setenv("ADMIN_USERNAMES", "tester,someone")
    get_settings.cache_clear()
    try:
        assert get_settings().admin_username_set == {"tester", "someone"}

        claim = _claim(client, username="tester").json()
        assert claim["user"]["role"] == "ADMIN"

        me = client.get("/api/auth/me", headers=_auth_header(claim["token"]))
        assert me.json()["user"]["role"] == "ADMIN"
    finally:
        get_settings.cache_clear()


def test_require_admin_guard():
    learner = User(id="u_2", username="learner", role="LEARNER")
    admin = User(id="u_3", username="root", role="ADMIN")

    assert require_admin(admin) is admin
    try:
        require_admin(learner)
    except HTTPException as exc:
        assert exc.status_code == 403
    else:  # pragma: no cover - 走到这里说明守卫失效
        raise AssertionError("普通用户不应通过管理员守卫")
