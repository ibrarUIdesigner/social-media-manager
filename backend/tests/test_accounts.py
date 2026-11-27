"""Adapter and OAuth-flow tests against recorded-style fixtures (httpx.MockTransport).
These do NOT touch the real platforms: all adapters are untested live."""

import base64
import hashlib
import json
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.core.crypto import decrypt, encrypt
from app.core.db import SessionLocal
from app.integrations.base import set_transport
from app.models import AccountToken, SocialAccount
from tests.conftest import signup

CAPTURED: dict = {}
FAIL_VERIFY = {"on": False}


def handler(req: httpx.Request) -> httpx.Response:
    url, host = str(req.url), req.url.host
    if "linkedin.com/oauth/v2/accessToken" in url:
        return httpx.Response(
            200,
            json={
                "access_token": "li-access-SECRET",
                "expires_in": 5184000,
                "scope": "openid,profile,w_member_social",
            },
        )
    if "linkedin.com/v2/userinfo" in url:
        if FAIL_VERIFY["on"]:
            return httpx.Response(401, json={"message": "invalid token"})
        return httpx.Response(200, json={"sub": "li-123", "name": "Dev Tester"})
    if host == "api.x.com" and req.url.path == "/2/oauth2/token":
        CAPTURED["x_token_body"] = parse_qs(req.content.decode())
        return httpx.Response(
            200,
            json={
                "access_token": "x-access-SECRET",
                "refresh_token": "x-refresh-SECRET",
                "expires_in": 7200,
                "scope": "tweet.read tweet.write users.read offline.access",
            },
        )
    if host == "api.x.com" and req.url.path == "/2/users/me":
        return httpx.Response(
            200, json={"data": {"id": "x-1", "username": "devtester", "name": "Dev"}}
        )
    if host == "graph.facebook.com" and req.url.path.endswith("/oauth/access_token"):
        if "fb_exchange_token" in str(req.url):
            return httpx.Response(
                200, json={"access_token": "meta-long-SECRET", "expires_in": 5184000}
            )
        return httpx.Response(200, json={"access_token": "meta-short-SECRET"})
    if host == "graph.facebook.com" and req.url.path.endswith("/me/accounts"):
        return httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": "page-1",
                        "name": "Dev Page",
                        "access_token": "page-token-SECRET",
                        "instagram_business_account": {"id": "ig-1", "username": "devtester_ig"},
                    },
                    {"id": "page-2", "name": "No IG Page", "access_token": "page2-SECRET"},
                ]
            },
        )
    if host == "graph.facebook.com":  # node verify
        return httpx.Response(200, json={"id": "ok"})
    return httpx.Response(404, json={})


@pytest.fixture(autouse=True)
def platforms(monkeypatch):
    s = get_settings()
    import base64 as b

    monkeypatch.setattr(s, "token_encryption_key", b.urlsafe_b64encode(b"k" * 32).decode())
    for k, v in {
        "linkedin_client_id": "li-id",
        "linkedin_client_secret": "li-secret",
        "x_client_id": "x-id",
        "x_client_secret": "x-secret",
        "meta_app_id": "meta-id",
        "meta_app_secret": "meta-secret",
    }.items():
        monkeypatch.setattr(s, k, v)
    CAPTURED.clear()
    FAIL_VERIFY["on"] = False
    set_transport(httpx.MockTransport(handler))
    yield
    set_transport(None)


def _setup(client):
    h = signup(client)
    wid = client.get("/api/workspaces").json()[0]["id"]
    return {**h, "X-Workspace-Id": wid}


def _connect(client, hh, platform, code="auth-code"):
    r = client.post(f"/api/accounts/{platform}/connect", headers=hh)
    assert r.status_code == 200, r.text
    url = r.json()["auth_url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    cb = client.get(
        f"/api/oauth/{platform}/callback",
        params={"code": code, "state": state},
        follow_redirects=False,
    )
    return url, state, cb


def test_encryption_roundtrip_and_ciphertext_differs():
    a, b = encrypt("secret-token"), encrypt("secret-token")
    assert a != b and "secret-token" not in a
    assert decrypt(a) == "secret-token"


def test_platform_status_and_unconfigured(client, monkeypatch):
    hh = _setup(client)
    data = client.get("/api/platforms", headers=hh).json()
    assert data["encryption_ready"] and all(p["configured"] for p in data["platforms"])
    monkeypatch.setattr(get_settings(), "x_client_id", "")
    r = client.post("/api/accounts/x/connect", headers=hh)
    assert r.status_code == 409 and "X_CLIENT_ID" in r.json()["detail"]


def test_linkedin_connect_stores_encrypted_token_never_exposed(client):
    hh = _setup(client)
    _, _, cb = _connect(client, hh, "linkedin")
    assert cb.status_code == 302 and "connected=1" in cb.headers["location"]
    accts = client.get("/api/accounts", headers=hh)
    assert "SECRET" not in accts.text and "access_token" not in accts.text
    a = accts.json()[0]
    assert a["status"] == "connected" and a["handle"] == "Dev Tester"
    assert a["capabilities"]["can_publish"] is True
    with SessionLocal() as db:
        row = db.scalar(select(AccountToken))
        assert "li-access-SECRET" not in row.access_token_enc
        assert decrypt(row.access_token_enc) == "li-access-SECRET"
        assert row.refresh_token_enc is None  # LinkedIn gave none; we do not invent one


def test_x_uses_pkce_and_stores_refresh_token(client):
    hh = _setup(client)
    url, _, cb = _connect(client, hh, "x")
    q = parse_qs(urlparse(url).query)
    assert q["code_challenge_method"] == ["S256"]
    verifier = CAPTURED["x_token_body"]["code_verifier"][0]
    digest = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    )
    assert digest == q["code_challenge"][0]
    assert "connected=1" in cb.headers["location"]
    with SessionLocal() as db:
        assert decrypt(db.scalar(select(AccountToken)).refresh_token_enc) == "x-refresh-SECRET"
    assert client.get("/api/accounts", headers=hh).json()[0]["handle"] == "@devtester"


def test_facebook_one_account_per_page_and_instagram_skips_unlinked(client):
    hh = _setup(client)
    _, _, cb = _connect(client, hh, "facebook")
    assert "connected=2" in cb.headers["location"]
    _, _, cb = _connect(client, hh, "instagram")
    assert "connected=1" in cb.headers["location"]
    accts = {
        (a["platform"], a["handle"]): a for a in client.get("/api/accounts", headers=hh).json()
    }
    assert ("facebook", "Dev Page") in accts and ("facebook", "No IG Page") in accts
    ig = accts[("instagram", "@devtester_ig")]
    assert ig["capabilities"]["media_required"] is True
    with SessionLocal() as db:  # Page tokens are stored, not the user token
        ig_row = db.scalar(select(SocialAccount).where(SocialAccount.platform == "instagram"))
        tok = db.scalar(select(AccountToken).where(AccountToken.social_account_id == ig_row.id))
        assert decrypt(tok.access_token_enc) == "page-token-SECRET"


def test_state_is_single_use_and_validated(client):
    hh = _setup(client)
    _, state, cb = _connect(client, hh, "linkedin")
    assert "connected=1" in cb.headers["location"]
    replay = client.get(
        "/api/oauth/linkedin/callback", params={"code": "c", "state": state}, follow_redirects=False
    )
    assert "error=" in replay.headers["location"]
    bogus = client.get(
        "/api/oauth/linkedin/callback",
        params={"code": "c", "state": "nope"},
        follow_redirects=False,
    )
    assert "error=" in bogus.headers["location"]
    wrong_platform = client.post("/api/accounts/x/connect", headers=hh).json()["auth_url"]
    st = parse_qs(urlparse(wrong_platform).query)["state"][0]
    r = client.get(
        "/api/oauth/linkedin/callback", params={"code": "c", "state": st}, follow_redirects=False
    )
    assert "error=" in r.headers["location"]


def test_user_denied_access_connects_nothing(client):
    hh = _setup(client)
    r = client.get(
        "/api/oauth/linkedin/callback", params={"error": "access_denied"}, follow_redirects=False
    )
    assert "error=" in r.headers["location"]
    assert client.get("/api/accounts", headers=hh).json() == []


def test_other_user_cannot_complete_my_state(client):
    hh = _setup(client)
    url = client.post("/api/accounts/linkedin/connect", headers=hh).json()["auth_url"]
    state = parse_qs(urlparse(url).query)["state"][0]
    client.cookies.clear()
    signup(client, "other@example.com")
    r = client.get(
        "/api/oauth/linkedin/callback", params={"code": "c", "state": state}, follow_redirects=False
    )
    assert "error=" in r.headers["location"]


def test_health_check_marks_expired_on_401_then_recovers(client):
    hh = _setup(client)
    _connect(client, hh, "linkedin")
    aid = client.get("/api/accounts", headers=hh).json()[0]["id"]
    FAIL_VERIFY["on"] = True
    a = client.post(f"/api/accounts/{aid}/check", headers=hh).json()
    assert a["status"] == "expired" and "Reconnect" in a["status_detail"]
    FAIL_VERIFY["on"] = False
    assert client.post(f"/api/accounts/{aid}/check", headers=hh).json()["status"] == "connected"


def test_expired_token_without_refresh_requires_reconnect(client):
    hh = _setup(client)
    _connect(client, hh, "linkedin")
    aid = client.get("/api/accounts", headers=hh).json()[0]["id"]
    with SessionLocal() as db:
        row = db.scalar(select(AccountToken))
        row.expires_at = datetime.now(UTC) - timedelta(days=1)
        db.commit()
    a = client.post(f"/api/accounts/{aid}/check", headers=hh).json()
    assert a["status"] == "expired"


def test_disconnect_deletes_credentials_and_isolation(client):
    hh = _setup(client)
    _connect(client, hh, "linkedin")
    aid = client.get("/api/accounts", headers=hh).json()[0]["id"]
    assert client.delete(f"/api/accounts/{aid}", headers=hh).status_code == 409
    d = client.post(f"/api/accounts/{aid}/disconnect", headers=hh).json()
    assert d["status"] == "disconnected"
    with SessionLocal() as db:
        assert db.scalar(select(AccountToken)) is None
    assert client.delete(f"/api/accounts/{aid}", headers=hh).status_code == 204
    # isolation: a second user cannot see or act on accounts
    _connect(client, hh, "x")
    xid = client.get("/api/accounts", headers=hh).json()[0]["id"]
    client.cookies.clear()
    h2 = signup(client, "other2@example.com")
    w2 = {**h2, "X-Workspace-Id": client.get("/api/workspaces").json()[0]["id"]}
    assert client.post(f"/api/accounts/{xid}/check", headers=w2).status_code == 404
    assert client.post(f"/api/accounts/{xid}/disconnect", headers=w2).status_code == 404
    assert client.get("/api/accounts", headers=w2).json() == []
    # and cannot reach user one's workspace by guessing its id
    assert client.get("/api/accounts", headers=hh).status_code == 404


def test_fallback_account_is_export_only(client):
    hh = _setup(client)
    r = client.post("/api/accounts-fallback", json={"platform": "x", "handle": "@me"}, headers=hh)
    assert r.status_code == 201
    a = r.json()
    assert a["status"] == "fallback" and a["capabilities"]["can_publish"] is False
    assert client.post(f"/api/accounts/{a['id']}/check", headers=hh).json()["status"] == "fallback"
    dup = client.post("/api/accounts-fallback", json={"platform": "x", "handle": "@ME"}, headers=hh)
    assert dup.status_code == 409


def test_audit_records_connection_events(client):
    hh = _setup(client)
    _connect(client, hh, "linkedin")
    actions = [a["action"] for a in client.get("/api/audit", headers=hh).json()]
    assert "account.connect" in actions
    assert json.dumps(client.get("/api/audit", headers=hh).json()).count("SECRET") == 0
