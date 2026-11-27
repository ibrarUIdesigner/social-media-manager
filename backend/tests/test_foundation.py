from tests.conftest import signup


def _ws(client):
    return client.get("/api/workspaces").json()


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_register_creates_unconfirmed_personal_workspace(client):
    h = signup(client)
    ws = _ws(client)
    assert len(ws) == 1 and ws[0]["type"] == "personal"
    p = client.get("/api/brand-profile", headers={**h, "X-Workspace-Id": ws[0]["id"]}).json()
    assert p["is_confirmed"] is False


def test_unauthenticated_blocked(client):
    assert client.get("/api/workspaces").status_code == 401


def test_csrf_required_on_writes(client):
    signup(client)
    r = client.post("/api/workspaces", json={"type": "agency", "name": "Agency"})
    assert r.status_code == 403


def test_login_wrong_password(client):
    signup(client)
    client.cookies.clear()
    r = client.post(
        "/api/auth/login", json={"email": "a@example.com", "password": "nope-nope-nope"}
    )
    assert r.status_code == 401


def test_refresh_rotation_and_reuse_detection(client):
    h = signup(client)
    old = client.cookies.get("bp_refresh")
    r = client.post("/api/auth/refresh", headers=h)
    assert r.status_code == 200
    assert client.cookies.get("bp_refresh") != old
    csrf = client.cookies.get("bp_csrf")
    client.cookies.clear()
    client.cookies.set("bp_refresh", old, domain="testserver.local", path="/api/auth")
    client.cookies.set("bp_csrf", csrf, domain="testserver.local", path="/")
    r = client.post("/api/auth/refresh", headers={"X-CSRF-Token": csrf})
    assert r.status_code == 401


def test_workspace_isolation(client):
    h1 = signup(client, "one@example.com")
    ws1 = _ws(client)[0]["id"]
    client.post(
        "/api/facts",
        json={"statement": "Ten years of experience"},
        headers={**h1, "X-Workspace-Id": ws1},
    )
    client.cookies.clear()
    h2 = signup(client, "two@example.com")
    # user two cannot touch user one's workspace
    r = client.get("/api/facts", headers={**h2, "X-Workspace-Id": ws1})
    assert r.status_code == 404
    ws2 = _ws(client)[0]["id"]
    assert client.get("/api/facts", headers={**h2, "X-Workspace-Id": ws2}).json() == []


def test_facts_crud_and_audit(client):
    h = signup(client)
    wid = _ws(client)[0]["id"]
    hh = {**h, "X-Workspace-Id": wid}
    f = client.post("/api/facts", json={"statement": "Built 3 AI agents"}, headers=hh).json()
    client.patch(f"/api/facts/{f['id']}", json={"is_active": False}, headers=hh)
    assert client.get("/api/facts", headers=hh).json()[0]["is_active"] is False
    assert client.delete(f"/api/facts/{f['id']}", headers=hh).status_code == 204
    actions = [a["action"] for a in client.get("/api/audit", headers=hh).json()]
    assert {"fact.create", "fact.update", "fact.delete"} <= set(actions)


def test_agency_workspace_and_profile_confirm(client):
    h = signup(client)
    r = client.post("/api/workspaces", json={"type": "agency", "name": "Acme Agency"}, headers=h)
    assert r.status_code == 201
    hh = {**h, "X-Workspace-Id": r.json()["id"]}
    p = client.get("/api/brand-profile", headers=hh).json()
    p["confirm"] = True
    p["tone"] = "Direct"
    out = client.put("/api/brand-profile", json=p, headers=hh).json()
    assert out["is_confirmed"] and out["tone"] == "Direct"


def test_ai_test_reports_unconfigured(client):
    h = signup(client)
    wid = _ws(client)[0]["id"]
    r = client.post("/api/ai/test", json={"prompt": "hi"}, headers={**h, "X-Workspace-Id": wid})
    assert r.status_code == 503 and "No AI provider" in r.json()["detail"]


def test_prompt_context_includes_only_active_facts(client):
    from app.ai.context import build_system_prompt
    from app.core.db import SessionLocal

    h = signup(client)
    wid = _ws(client)[0]["id"]
    hh = {**h, "X-Workspace-Id": wid}
    client.post("/api/facts", json={"statement": "Active fact"}, headers=hh)
    f = client.post("/api/facts", json={"statement": "Inactive fact"}, headers=hh).json()
    client.patch(f"/api/facts/{f['id']}", json={"is_active": False}, headers=hh)
    with SessionLocal() as db:
        prompt, n = build_system_prompt(db, wid)
    assert n == 1 and "Active fact" in prompt and "Inactive fact" not in prompt
    assert "Muhammad Ibrar" in prompt


def test_password_reset_flow(client, monkeypatch, capsys):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "dev_print_reset_links", True)
    signup(client)
    client.cookies.clear()
    assert client.post("/api/auth/forgot", json={"email": "a@example.com"}).status_code == 202
    assert client.post("/api/auth/forgot", json={"email": "nobody@example.com"}).status_code == 202
    token = capsys.readouterr().out.split("token=")[1].split()[0]
    r = client.post("/api/auth/reset", json={"token": token, "password": "brand-new-password"})
    assert r.status_code == 204
    assert (
        client.post(
            "/api/auth/reset", json={"token": token, "password": "another-password1"}
        ).status_code
        == 400
    )
    ok = client.post(
        "/api/auth/login", json={"email": "a@example.com", "password": "brand-new-password"}
    )
    assert ok.status_code == 200
