"""Developer-app credentials entered in the UI instead of .env."""

import base64

import httpx
import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.integrations.base import set_transport
from app.models import AuditLog, PlatformSetting
from app.services import platform_config as pc
from tests.conftest import signup


@pytest.fixture()
def cfg(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "token_encryption_key", base64.urlsafe_b64encode(b"k" * 32).decode())
    for k in pc.FIELDS:  # a clean .env: nothing configured
        monkeypatch.setattr(s, k, False if k == "meta_request_engagement_scopes" else "")
    monkeypatch.setattr(s, "meta_graph_version", "v21.0")
    pc._ENV.clear()
    yield s
    pc._ENV.clear()
    set_transport(None)


def hdr(client):
    h = signup(client)
    wid = client.get("/api/workspaces").json()[0]["id"]
    return {**h, "X-Workspace-Id": wid}


def field(data, group, key):
    g = next(g for g in data["groups"] if g["id"] == group)
    return next(f for f in g["fields"] if f["key"] == key)


def test_saved_credentials_configure_the_platform_without_env(client, cfg):
    hh = hdr(client)
    before = {
        p["platform"]: p["configured"]
        for p in client.get("/api/platforms", headers=hh).json()["platforms"]
    }
    assert before["linkedin"] is False and before["facebook"] is False
    r = client.put(
        "/api/platform-config/linkedin",
        json={"values": {"linkedin_client_id": "abc123", "linkedin_client_secret": "s3cret-value"}},
        headers=hh,
    )
    assert r.status_code == 200
    after = {
        p["platform"]: p["configured"]
        for p in client.get("/api/platforms", headers=hh).json()["platforms"]
    }
    assert after["linkedin"] is True and after["facebook"] is False
    assert cfg.linkedin_client_id == "abc123" and cfg.linkedin_client_secret == "s3cret-value"


def test_secrets_are_encrypted_and_never_returned_or_audited(client, cfg):
    hh = hdr(client)
    r = client.put(
        "/api/platform-config/x",
        json={"values": {"x_client_id": "xid-1", "x_client_secret": "TOP-SECRET-xyz"}},
        headers=hh,
    )
    assert (
        "TOP-SECRET-xyz" not in r.text
        and "TOP-SECRET-xyz" not in client.get("/api/platform-config", headers=hh).text
    )
    sec = field(r.json(), "x", "x_client_secret")
    assert sec["is_set"] and sec["value"] is None and sec["source"] == "app"
    assert field(r.json(), "x", "x_client_id")["value"] == "xid-1"
    with SessionLocal() as db:
        row = db.get(PlatformSetting, "x_client_secret")
        assert row.is_secret and "TOP-SECRET" not in row.value
        assert db.get(PlatformSetting, "x_client_id").value == "xid-1"
        logs = [
            str(a.details)
            for a in db.scalars(select(AuditLog).where(AuditLog.action.like("platform_config%")))
        ]
        assert logs and all("TOP-SECRET" not in x and "xid-1" not in x for x in logs)


def test_blank_values_keep_what_is_stored_and_clear_restores_env(client, cfg):
    hh = hdr(client)
    cfg.linkedin_client_id = "from-env"
    pc._ENV.clear()
    client.put(
        "/api/platform-config/linkedin",
        json={"values": {"linkedin_client_id": "from-ui"}},
        headers=hh,
    )
    assert cfg.linkedin_client_id == "from-ui"
    client.put(
        "/api/platform-config/linkedin", json={"values": {"linkedin_client_id": "  "}}, headers=hh
    )
    assert cfg.linkedin_client_id == "from-ui"
    r = client.delete("/api/platform-config/linkedin/linkedin_client_id", headers=hh)
    assert r.status_code == 200 and cfg.linkedin_client_id == "from-env"
    assert field(r.json(), "linkedin", "linkedin_client_id")["source"] == "env"


def test_validation_and_unknown_keys(client, cfg):
    hh = hdr(client)
    put = lambda g, v: client.put(f"/api/platform-config/{g}", json={"values": v}, headers=hh)  # noqa: E731
    assert put("general", {"oauth_redirect_base": "not a url"}).status_code == 422
    assert put("meta", {"meta_graph_version": "21"}).status_code == 422
    assert put("meta", {"meta_app_id": "has space"}).status_code == 422
    assert put("meta", {"x_client_id": "nope"}).status_code == 422  # key from another group
    assert put("nope", {"a": "b"}).status_code == 422
    assert client.delete("/api/platform-config/meta/x_client_id", headers=hh).status_code == 404
    ok = put("general", {"oauth_redirect_base": "https://tunnel.example.com/"})
    assert ok.status_code == 200 and cfg.oauth_redirect_base == "https://tunnel.example.com"
    redirects = next(g for g in ok.json()["groups"] if g["id"] == "linkedin")["redirect_uris"]
    assert redirects[0]["uri"] == "https://tunnel.example.com/api/oauth/linkedin/callback"


def test_secret_needs_encryption_key_but_plain_settings_do_not(client, cfg, monkeypatch):
    hh = hdr(client)
    monkeypatch.setattr(cfg, "token_encryption_key", "")
    r = client.put(
        "/api/platform-config/meta", json={"values": {"meta_app_secret": "abc"}}, headers=hh
    )
    assert r.status_code == 422 and "TOKEN_ENCRYPTION_KEY" in r.json()["detail"]
    assert (
        client.put(
            "/api/platform-config/meta", json={"values": {"meta_app_id": "123"}}, headers=hh
        ).status_code
        == 200
    )
    assert client.get("/api/platform-config", headers=hh).json()["encryption_ready"] is False


def test_requires_login_and_bool_toggle(client, cfg):
    assert client.get("/api/platform-config").status_code == 401
    hh = hdr(client)
    r = client.put(
        "/api/platform-config/meta",
        json={"values": {"meta_request_engagement_scopes": True}},
        headers=hh,
    )
    assert r.status_code == 200 and cfg.meta_request_engagement_scopes is True
    r = client.put(
        "/api/platform-config/meta",
        json={"values": {"meta_request_engagement_scopes": False}},
        headers=hh,
    )
    assert cfg.meta_request_engagement_scopes is False


def test_meta_verify_reports_success_and_rejection(client, cfg):
    hh = hdr(client)
    assert client.post("/api/platform-config/meta/verify", headers=hh).json()["ok"] is False
    client.put(
        "/api/platform-config/meta",
        json={"values": {"meta_app_id": "1", "meta_app_secret": "bad"}},
        headers=hh,
    )
    seen = {}

    def good(req: httpx.Request) -> httpx.Response:
        seen["q"] = dict(req.url.params)
        return httpx.Response(200, json={"access_token": "app|tok", "token_type": "bearer"})

    set_transport(httpx.MockTransport(good))
    r = client.post("/api/platform-config/meta/verify", headers=hh).json()
    assert (
        r["ok"] is True
        and "app|tok" not in str(r)
        and seen["q"]["grant_type"] == "client_credentials"
    )

    set_transport(
        httpx.MockTransport(
            lambda req: httpx.Response(400, json={"error": {"message": "Invalid client secret"}})
        )
    )
    r = client.post("/api/platform-config/meta/verify", headers=hh).json()
    assert r["ok"] is False and "Invalid client secret" in r["message"]
