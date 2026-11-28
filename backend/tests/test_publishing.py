"""Media library, approval workflow, scheduling and the publisher.
Platforms are simulated with httpx.MockTransport; nothing here touches a real API."""

import base64
import struct
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.core.crypto import encrypt
from app.core.db import SessionLocal
from app.integrations.base import set_transport
from app.models import (
    AccountToken,
    ContentItem,
    MediaAsset,
    PostVariant,
    PublishAttempt,
    SocialAccount,
)
from app.services import publishing as pub
from app.workers.scheduler import start_scheduler, tick
from tests.conftest import signup

NET: dict = {}


def script(key: str):
    q = NET.setdefault(key, [])
    return q.pop(0) if q else "ok"


def handler(req: httpx.Request) -> httpx.Response:
    url, host, path = str(req.url), req.url.host, req.url.path
    if req.method != "GET":
        NET.setdefault("calls", []).append((req.method, url, req.content))
    if host == "upload.linkedin.test":
        return httpx.Response(201)
    if host == "api.linkedin.com" and "initializeUpload" in url:
        return httpx.Response(
            200,
            json={
                "value": {"uploadUrl": "https://upload.linkedin.test/u", "image": "urn:li:image:1"}
            },
        )
    if host == "api.linkedin.com" and path == "/rest/posts":
        r = script("linkedin")
        if r == "ok":
            return httpx.Response(201, headers={"x-restli-id": "urn:li:share:123"})
        headers = {"retry-after": "120"} if r == 429 else {}
        return httpx.Response(int(r), headers=headers, json={"message": "nope"})
    if host == "api.x.com" and path == "/2/tweets":
        r = script("x")
        if r == "ok":
            NET["x_n"] = NET.get("x_n", 0) + 1
            return httpx.Response(201, json={"data": {"id": f"t{NET['x_n']}"}})
        return httpx.Response(int(r), json={"title": "err"})
    if host == "graph.facebook.com" and path.endswith("/feed"):
        return httpx.Response(200, json={"id": "page_1"})
    if host == "graph.facebook.com" and path.endswith("/photos"):
        return httpx.Response(200, json={"id": "ph1", "post_id": "page_ph1"})
    if host == "graph.facebook.com" and path.endswith("/media"):
        return httpx.Response(200, json={"id": "container-1"})
    if host == "graph.facebook.com" and path.endswith("/media_publish"):
        return httpx.Response(200, json={"id": "ig_1"})
    return httpx.Response(404, json={})


@pytest.fixture(autouse=True)
def net(monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "token_encryption_key", base64.urlsafe_b64encode(b"k" * 32).decode())
    NET.clear()
    set_transport(httpx.MockTransport(handler))
    yield
    set_transport(None)


# ----------------------------------------------------------------- builders
def world(client):
    h = signup(client)
    wid = client.get("/api/workspaces").json()[0]["id"]
    return {**h, "X-Workspace-Id": wid}, wid


def mk_account(ws_id, platform="linkedin", status="connected", mode="api"):
    with SessionLocal() as db:
        a = SocialAccount(
            workspace_id=ws_id,
            platform=platform,
            mode=mode,
            external_id=f"ext-{platform}-{mode}-{uuid.uuid4().hex[:6]}",
            handle="@dev" if platform == "x" else "Dev",
            display_name="Dev",
            status=status,
            capabilities={"can_publish": True},
        )
        db.add(a)
        db.flush()
        if mode == "api":
            db.add(
                AccountToken(
                    social_account_id=a.id, access_token_enc=encrypt("tok-SECRET"), scopes=[]
                )
            )
        db.commit()
        return a.id


def mk_variant(ws_id, platform="linkedin", body="A useful post about testing.", **kw):
    with SessionLocal() as db:
        item = ContentItem(workspace_id=ws_id, title=kw.pop("title", "Title"), importance="routine")
        db.add(item)
        db.flush()
        v = PostVariant(
            content_item_id=item.id,
            workspace_id=ws_id,
            platform=platform,
            body=body,
            hashtags=kw.pop("hashtags", []),
            status=kw.pop("status", "draft"),
            importance=kw.pop("importance", "routine"),
            requires_approval=kw.pop("requires_approval", False),
            claims=[],
            claims_verified=True,
            flags=kw.pop("flags", []),
            ai_metadata={},
            **kw,
        )
        db.add(v)
        db.commit()
        return v.id


def get_v(vid):
    with SessionLocal() as db:
        v = db.get(PostVariant, vid)
        db.expunge(v)
        return v


def attempts(vid):
    with SessionLocal() as db:
        return list(
            db.scalars(
                select(PublishAttempt)
                .where(PublishAttempt.post_variant_id == vid)
                .order_by(PublishAttempt.attempt_no)
            )
        )


def resume(client, hh):
    r = client.patch("/api/automation", json={"is_paused": False}, headers=hh)
    assert r.status_code == 200 and r.json()["workspace"]["is_paused"] is False


def sched(client, hh, vid, acct, when=None):
    body = {"account_id": acct}
    if when:
        body["scheduled_for"] = when.isoformat()
    return client.post(f"/api/variants/{vid}/schedule", json=body, headers=hh)


def run_due(offset_minutes=1):
    return tick(datetime.now(UTC) + timedelta(minutes=offset_minutes))


def posts(host_part):
    return [c for c in NET.get("calls", []) if host_part in c[1]]


# ----------------------------------------------------------------- media fixtures
def png(w, h):
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + ihdr + b"\0\0\0\0"


def jpeg(w, h):
    sof = b"\xff\xc0" + struct.pack(">HBHHB", 11, 8, h, w, 1) + b"\x01\x11\x00"
    return (
        b"\xff\xd8"
        + b"\xff\xe0"
        + struct.pack(">H", 16)
        + b"JFIF\0"
        + b"\0" * 9
        + sof
        + b"\xff\xd9"
    )


def gif(w, h):
    return b"GIF89a" + struct.pack("<HH", w, h) + b"\0\0\0;"


def webp_vp8x(w, h):
    body = (
        b"VP8X"
        + struct.pack("<I", 10)
        + b"\0\0\0\0"
        + (w - 1).to_bytes(3, "little")
        + (h - 1).to_bytes(3, "little")
    )
    return b"RIFF" + struct.pack("<I", 4 + len(body)) + b"WEBP" + body


def box(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I4s", 8 + len(body), kind) + body


def mp4(w, h, seconds, scale=1000):
    ftyp = box(b"ftyp", b"isom\0\0\0\0isom")
    mvhd = box(
        b"mvhd", b"\0\0\0\0" + b"\0" * 8 + struct.pack(">II", scale, seconds * scale) + b"\0" * 80
    )
    tkhd = box(b"tkhd", b"\0\0\0\0" + b"\0" * 72 + struct.pack(">II", w << 16, h << 16))
    return ftyp + box(b"moov", mvhd + box(b"trak", tkhd))


def upload(client, hh, data, name="x.png", category="uploaded", **form):
    h = {k: v for k, v in hh.items()}
    return client.post(
        "/api/media",
        headers=h,
        files={"file": (name, data, "application/octet-stream")},
        data={"category": category, **form},
    )


# ================================================================= media library
def test_upload_sniffs_real_type_and_reads_dimensions(client):
    hh, _ = world(client)
    r = upload(
        client, hh, png(1200, 630), name="renamed.jpg", alt_text="Cover", tags="brand, cover"
    )
    assert r.status_code == 201, r.text
    m = r.json()
    assert m["mime_type"] == "image/png" and (m["width"], m["height"]) == (1200, 630)
    assert m["tags"] == ["brand", "cover"] and m["alt_text"] == "Cover"
    for data, mime, size in [
        (jpeg(800, 600), "image/jpeg", (800, 600)),
        (gif(32, 24), "image/gif", (32, 24)),
        (webp_vp8x(640, 480), "image/webp", (640, 480)),
    ]:
        j = upload(client, hh, data).json()
        assert j["mime_type"] == mime and (j["width"], j["height"]) == size


def test_video_metadata_from_container(client):
    hh, _ = world(client)
    v = upload(client, hh, mp4(1920, 1080, 12), name="demo.mp4", category="project_videos").json()
    assert v["mime_type"] == "video/mp4" and (v["width"], v["height"]) == (1920, 1080)
    assert v["duration_seconds"] == pytest.approx(12.0)


def test_upload_rejects_bad_files_and_categories(client):
    hh, _ = world(client)
    assert upload(client, hh, b"just text, not an image", name="a.png").status_code == 422
    assert upload(client, hh, b"").status_code == 422
    assert upload(client, hh, png(10, 10), category="nonsense").status_code == 422
    assert upload(client, hh, b"<svg onload=alert(1)>", name="x.svg").status_code == 422


def test_media_search_filter_patch_and_file_access_isolation(client):
    hh, _ = world(client)
    a = upload(
        client, hh, png(100, 100), name="logo-main.png", category="logos", tags="brand"
    ).json()
    upload(client, hh, mp4(640, 360, 3), name="demo.mp4", category="project_videos")
    assert len(client.get("/api/media", headers=hh).json()) == 2
    assert len(client.get("/api/media?category=logos", headers=hh).json()) == 1
    assert len(client.get("/api/media?kind=video", headers=hh).json()) == 1
    assert len(client.get("/api/media?q=LOGO", headers=hh).json()) == 1
    assert len(client.get("/api/media?q=brand", headers=hh).json()) == 1
    p = client.patch(
        f"/api/media/{a['id']}", json={"alt_text": "Logo", "category": "brand_graphics"}, headers=hh
    )
    assert p.json()["alt_text"] == "Logo" and p.json()["category"] == "brand_graphics"
    f = client.get(f"/api/media/{a['id']}/file")
    assert f.status_code == 200 and f.headers["content-type"] == "image/png"
    assert f.headers["x-content-type-options"] == "nosniff"

    client.cookies.clear()
    h2 = signup(client, "other-media@example.com")
    w2 = {**h2, "X-Workspace-Id": client.get("/api/workspaces").json()[0]["id"]}
    assert client.get(f"/api/media/{a['id']}/file").status_code == 404
    assert (
        client.patch(f"/api/media/{a['id']}", json={"alt_text": "x"}, headers=w2).status_code == 404
    )
    assert client.get("/api/media", headers=w2).json() == []


def test_delete_media_removes_file_and_is_blocked_while_scheduled(client):
    hh, wid = world(client)
    acct = mk_account(wid)
    m = upload(client, hh, png(1200, 630)).json()
    with SessionLocal() as db:
        path = pub.path_of(db.get(MediaAsset, m["id"]))
    assert path.exists()
    vid = mk_variant(wid)
    assert (
        client.put(
            f"/api/variants/{vid}/media", json={"media_ids": [m["id"]]}, headers=hh
        ).status_code
        == 200
    )
    assert sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(hours=1)).status_code == 200
    assert client.delete(f"/api/media/{m['id']}", headers=hh).status_code == 409
    client.post(f"/api/variants/{vid}/cancel", headers=hh)
    assert client.delete(f"/api/media/{m['id']}", headers=hh).status_code == 204
    assert not path.exists()


def test_platform_media_checks(client):
    hh, wid = world(client)
    big = upload(client, hh, png(1200, 630)).json()  # PNG, 1.9:1
    tall = upload(client, hh, jpeg(400, 1000)).json()  # bad ratio
    ok_jpg = upload(client, hh, jpeg(1080, 1080)).json()

    def problems(platform, ids):
        vid = mk_variant(wid, platform=platform)
        r = client.put(f"/api/variants/{vid}/media", json={"media_ids": ids}, headers=hh)
        return r.json()["problems"]

    assert any("JPEG" in p for p in problems("instagram", [big["id"]]))
    assert any("aspect ratio" in p for p in problems("instagram", [tall["id"]]))
    assert any("PUBLIC_MEDIA_BASE_URL" in p for p in problems("instagram", [ok_jpg["id"]]))
    assert any("X" in p and "not supported" in p for p in problems("x", [big["id"]]))
    assert any("Only one image" in p for p in problems("linkedin", [big["id"], ok_jpg["id"]]))
    assert problems("linkedin", [big["id"]]) == []
    vid = mk_variant(wid, platform="instagram")
    assert any(
        "need an image" in p
        for p in client.get(f"/api/content/{_item_of(vid)}", headers=hh).json()["variants"][0][
            "problems"
        ]
    )


def _item_of(vid):
    with SessionLocal() as db:
        return db.get(PostVariant, vid).content_item_id


# ================================================================= workflow rules
def test_default_automation_is_paused_until_resumed(client):
    hh, _ = world(client)
    a = client.get("/api/automation", headers=hh).json()
    assert a["workspace"]["is_paused"] is True and a["workspace"]["max_retries"] == 3
    assert all(p["is_paused"] is False for p in a["platforms"])
    resume(client, hh)
    r = client.patch(
        "/api/automation", json={"is_paused": True, "paused_reason": "Holiday"}, headers=hh
    )
    assert r.json()["workspace"]["paused_reason"] == "Holiday"
    actions = [x["action"] for x in client.get("/api/audit", headers=hh).json()]
    assert "automation.update" in actions


def test_important_content_needs_approval_before_scheduling(client):
    hh, wid = world(client)
    acct = mk_account(wid)
    vid = mk_variant(wid, importance="important", requires_approval=True)
    r = sched(client, hh, vid, acct)
    assert r.status_code == 409 and "approval" in r.json()["detail"]
    assert client.post(f"/api/variants/{vid}/approve", json={}, headers=hh).status_code == 200
    assert (
        sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(hours=2)).json()["status"]
        == "scheduled"
    )


def test_flagged_content_requires_explicit_acknowledgement(client):
    hh, wid = world(client)
    vid = mk_variant(
        wid,
        importance="sensitive",
        requires_approval=True,
        status="needs_review",
        flags=["Unverified claim: x"],
    )
    r = client.post(f"/api/variants/{vid}/approve", json={}, headers=hh)
    assert r.status_code == 409 and "flags" in r.json()["detail"]
    ok = client.post(
        f"/api/variants/{vid}/approve",
        json={"acknowledge_flags": True, "comment": "Verified offline"},
        headers=hh,
    )
    assert ok.json()["status"] == "approved"
    actions = [a["action"] for a in client.get("/api/audit", headers=hh).json()]
    assert "approval.approve" in actions


def test_schedule_validations(client):
    hh, wid = world(client)
    li = mk_account(wid, "linkedin")
    fallback = mk_account(wid, "linkedin", mode="fallback", status="fallback")
    down = mk_account(wid, "x", status="expired")
    vid = mk_variant(wid)
    assert "Fallback" in sched(client, hh, vid, fallback).json()["detail"]
    assert "not connected" in sched(client, hh, mk_variant(wid, "x"), down).json()["detail"]
    assert sched(client, hh, vid, down).status_code == 409  # wrong platform account
    assert (
        "past" in sched(client, hh, vid, li, datetime.now(UTC) - timedelta(days=1)).json()["detail"]
    )
    long_vid = mk_variant(wid, "x", body="y" * 300)
    xa = mk_account(wid, "x")
    r = sched(client, hh, long_vid, xa)
    assert r.status_code == 409 and "Fix before scheduling" in r.json()["detail"]
    assert sched(client, hh, vid, "nonexistent").status_code == 409


def test_editing_or_changing_media_resets_approval_and_schedule(client):
    hh, wid = world(client)
    acct = mk_account(wid)
    vid = mk_variant(wid)
    when = datetime.now(UTC) + timedelta(hours=3)
    assert sched(client, hh, vid, acct, when).json()["status"] == "scheduled"
    r = client.patch(
        f"/api/variants/{vid}",
        json={"body": "Edited body text here.", "hashtags": [], "cta": "", "media_suggestion": ""},
        headers=hh,
    )
    assert r.json()["status"] == "draft" and r.json()["scheduled_for"] is None
    assert sched(client, hh, vid, acct, when).status_code == 200
    m = upload(client, hh, png(1200, 630)).json()
    r = client.put(f"/api/variants/{vid}/media", json={"media_ids": [m["id"]]}, headers=hh)
    assert r.json()["status"] == "draft" and r.json()["scheduled_for"] is None


def test_cancel_reopen_reject(client):
    hh, wid = world(client)
    acct = mk_account(wid)
    vid = mk_variant(wid, importance="important", requires_approval=True)
    client.post(f"/api/variants/{vid}/approve", json={}, headers=hh)
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(hours=1))
    assert client.post(f"/api/variants/{vid}/reject", json={}, headers=hh).status_code == 409
    assert client.post(f"/api/variants/{vid}/cancel", headers=hh).json()["status"] == "cancelled"
    assert client.post(f"/api/variants/{vid}/reopen", headers=hh).json()["status"] == "draft"
    client.post(f"/api/variants/{vid}/approve", json={}, headers=hh)
    assert (
        client.post(f"/api/variants/{vid}/reject", json={"comment": "tone"}, headers=hh).json()[
            "status"
        ]
        == "draft"
    )


def test_workflow_isolation_between_users(client):
    hh, wid = world(client)
    vid = mk_variant(wid)
    client.cookies.clear()
    h2 = signup(client, "other-wf@example.com")
    w2 = {**h2, "X-Workspace-Id": client.get("/api/workspaces").json()[0]["id"]}
    for path, body in [
        ("approve", {}),
        ("cancel", None),
        ("schedule", {"account_id": "x"}),
        ("retry", {}),
        ("reopen", None),
    ]:
        r = (
            client.post(f"/api/variants/{vid}/{path}", json=body, headers=w2)
            if body is not None
            else client.post(f"/api/variants/{vid}/{path}", headers=w2)
        )
        assert r.status_code == 404, path


# ================================================================= publisher
def test_publishes_once_and_logs_the_attempt(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid, body="Tip (use parentheses) and _underscores_", hashtags=["AI", "Dev"])
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(minutes=5))
    run_due(0)  # not yet due
    assert posts("api.linkedin.com/rest/posts") == []
    assert run_due(10) == {"published": 1}
    v = get_v(vid)
    assert v.status == "published" and v.platform_post_id == "urn:li:share:123" and v.published_at
    a = attempts(vid)
    assert [(x.attempt_no, x.outcome) for x in a] == [(1, "success")]
    sent = posts("api.linkedin.com/rest/posts")
    assert len(sent) == 1
    body = sent[0][2].decode()
    assert "tok-SECRET" not in body and "#AI #Dev" in body and r"\\(use parentheses\\)" in body
    assert run_due(20) == {}  # nothing left to do, never republished
    assert len(posts("api.linkedin.com/rest/posts")) == 1


def test_immediate_publish_runs_in_background_after_resume(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid)
    r = sched(client, hh, vid, acct)  # no time = publish now
    assert r.status_code == 200
    assert get_v(vid).status == "published"


def test_double_fire_is_skipped_and_logged(client, monkeypatch):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid)
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(minutes=1))
    future = datetime.now(UTC) + timedelta(minutes=5)
    real_hold = pub._hold_reason
    fired = {"done": False}

    def racing_hold(db, v, ws, acct_, now):
        if not fired["done"]:  # a second worker publishes between our check and our claim
            fired["done"] = True
            with SessionLocal() as other:
                assert pub.publish_variant(other, vid, future) == "published"
        return real_hold(db, v, ws, acct_, now)

    monkeypatch.setattr(pub, "_hold_reason", racing_hold)
    with SessionLocal() as db:
        assert pub.publish_variant(db, vid, future) == "skipped"
    assert len(posts("api.linkedin.com/rest/posts")) == 1
    assert [x.outcome for x in attempts(vid)] == ["success", "skipped"]
    assert attempts(vid)[1].error_code == "duplicate_trigger"


def test_stored_post_id_blocks_any_republish(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(
        wid,
        status="scheduled",
        social_account_id=acct,
        scheduled_for=datetime.now(UTC) - timedelta(minutes=1),
        platform_post_id="urn:li:share:999",
    )
    with SessionLocal() as db:
        assert pub.publish_variant(db, vid) == "already_published"
    assert posts("api.linkedin.com/rest/posts") == [] and get_v(vid).status == "published"


def test_transient_failure_retries_with_backoff_then_succeeds(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid)
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(minutes=1))
    NET["linkedin"] = [500]
    assert run_due(2) == {"retry_scheduled": 1}
    v = get_v(vid)
    assert v.status == "scheduled" and v.attempt_count == 1 and v.next_attempt_at
    assert "Retrying" in v.last_error
    assert run_due(2) == {}  # backoff not elapsed
    assert run_due(10) == {"published": 1}
    assert [x.outcome for x in attempts(vid)] == ["transient_error", "success"]
    assert get_v(vid).last_error == ""


def test_retries_exhausted_marks_failed_and_manual_retry_works(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid)
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(minutes=1))
    NET["linkedin"] = [500, 500, 500]
    for minutes in (2, 10, 60):
        run_due(minutes)
    v = get_v(vid)
    assert v.status == "failed" and "Gave up after 3 attempts" in v.last_error
    assert [x.outcome for x in attempts(vid)] == ["transient_error"] * 3
    assert run_due(500) == {}  # failed posts are never retried automatically
    r = client.post(f"/api/variants/{vid}/retry", json={}, headers=hh)  # runs in background
    assert r.status_code == 200
    assert get_v(vid).status == "published"


def test_permanent_error_stops_and_401_expires_the_account(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    v400 = mk_variant(wid)
    sched(client, hh, v400, acct, datetime.now(UTC) + timedelta(minutes=1))
    NET["linkedin"] = [400]
    run_due(2)
    assert get_v(v400).status == "failed" and attempts(v400)[0].outcome == "permanent_error"
    assert get_v(v400).attempt_count == 0

    v401 = mk_variant(wid)
    sched(client, hh, v401, acct, datetime.now(UTC) + timedelta(minutes=1))
    NET["linkedin"] = [401]
    run_due(3)
    assert get_v(v401).status == "failed"
    with SessionLocal() as db:
        assert db.get(SocialAccount, acct).status == "expired"
    # held, not failed, while the account needs reconnecting
    v3 = mk_variant(wid)
    with SessionLocal() as db:  # bypass schedule() which also refuses expired accounts
        v = db.get(PostVariant, v3)
        v.status, v.social_account_id = "scheduled", acct
        v.scheduled_for = datetime.now(UTC)
        db.commit()
    assert run_due(5) == {"held": 1}
    assert "not connected" in get_v(v3).last_error


def test_rate_limit_sets_next_allowed_and_retries_later(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid)
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(minutes=1))
    NET["linkedin"] = [429]
    run_due(2)
    v = get_v(vid)
    assert v.status == "scheduled" and v.attempt_count == 1
    nxt = v.next_attempt_at if v.next_attempt_at.tzinfo else v.next_attempt_at.replace(tzinfo=UTC)
    assert nxt >= datetime.now(UTC) + timedelta(minutes=3)  # failed at +2 min, Retry-After 120s
    with SessionLocal() as db:
        assert db.get(SocialAccount, acct).next_allowed_at is not None
    assert run_due(3) == {}  # Retry-After window has not elapsed
    assert run_due(5) == {"published": 1}


def test_pause_holds_without_losing_posts_and_resume_continues(client):
    hh, wid = world(client)
    li, xa = mk_account(wid, "linkedin"), mk_account(wid, "x")
    a = mk_variant(wid, "linkedin")
    b = mk_variant(wid, "x", body="short x post")
    sched(client, hh, a, li, datetime.now(UTC) + timedelta(minutes=1))
    sched(client, hh, b, xa, datetime.now(UTC) + timedelta(minutes=1))
    assert run_due(5) == {"held": 2}  # default: workspace paused
    assert posts("api.linkedin.com") == [] and posts("api.x.com") == []
    assert get_v(a).status == "scheduled" and "paused" in get_v(a).last_error
    assert attempts(a) == []
    resume(client, hh)
    client.patch("/api/automation/x", json={"is_paused": True}, headers=hh)
    assert run_due(6) == {"published": 1, "held": 1}  # only LinkedIn went out
    assert get_v(a).status == "published" and get_v(b).status == "scheduled"
    client.patch("/api/automation/x", json={"is_paused": False}, headers=hh)
    assert run_due(7) == {"published": 1}
    assert len(posts("api.linkedin.com/rest/posts")) == 1  # nothing duplicated by resume
    assert len(posts("api.x.com/2/tweets")) == 1


def test_quiet_hours_and_daily_limit_hold(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    now = datetime.now(UTC)
    q = (now - timedelta(hours=1)).strftime("%H:%M"), (now + timedelta(hours=1)).strftime("%H:%M")
    client.patch(
        "/api/automation/linkedin", json={"quiet_start": q[0], "quiet_end": q[1]}, headers=hh
    )
    vid = mk_variant(wid)
    sched(client, hh, vid, acct, now + timedelta(seconds=30))
    assert run_due(0.6) == {"held": 1} and "quiet" in get_v(vid).last_error.lower()
    client.patch("/api/automation/linkedin", json={"clear_quiet_hours": True}, headers=hh)
    client.patch("/api/automation/linkedin", json={"daily_post_limit": 1}, headers=hh)
    first = mk_variant(wid)
    sched(client, hh, first, acct, now + timedelta(seconds=40))
    assert run_due(1) == {"published": 1, "held": 1}  # limit of one per day respected
    assert get_v(vid).status == "published" and get_v(first).status == "scheduled"
    assert "daily post limit" in get_v(first).last_error


def test_thread_resumes_after_partial_failure_without_reposting(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid, "x")
    vid = mk_variant(wid, "x", body="one\n---\ntwo\n---\nthree")
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(minutes=1))
    NET["x"] = ["ok", 500]  # part 1 posts, part 2 fails
    assert run_due(2) == {"retry_scheduled": 1}
    assert get_v(vid).publish_progress == ["t1"] and get_v(vid).platform_post_id is None
    assert run_due(10) == {"published": 1}
    texts = [c[2].decode() for c in posts("api.x.com/2/tweets")]
    assert len(texts) == 4  # t1, failed t2, retried t2, t3 - "one" was never posted twice
    assert sum('"text":"one"' in t.replace(" ", "") for t in texts) == 1
    assert get_v(vid).platform_post_id == "t1" and get_v(vid).publish_progress == ["t1", "t2", "t3"]
    assert "in_reply_to_tweet_id" in texts[2].replace(" ", "") or "in_reply_to_tweet_id" in texts[3]


def test_unexpected_error_fails_without_retry_to_avoid_duplicates(client, monkeypatch):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid)
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(minutes=1))
    from app.integrations.linkedin.adapter import LinkedInAdapter

    def boom(self, *a, **k):
        raise RuntimeError("bug after send")

    monkeypatch.setattr(LinkedInAdapter, "publish", boom)
    assert run_due(2) == {"failed": 1}
    v = get_v(vid)
    assert v.status == "failed" and "Check the platform" in v.last_error
    assert attempts(vid)[0].error_code == "internal"
    assert run_due(60) == {}


def test_crash_mid_publish_is_recovered_as_failed_and_needs_confirmation(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid, status="publishing", social_account_id=acct)
    with SessionLocal() as db:
        db.add(
            PublishAttempt(
                post_variant_id=vid,
                workspace_id=wid,
                attempt_no=1,
                started_at=datetime.now(UTC) - timedelta(hours=1),
            )
        )
        db.get(PostVariant, vid).updated_at = datetime.now(UTC) - timedelta(hours=1)
        db.commit()
    assert tick() == {"recovered": 1}
    v = get_v(vid)
    assert v.status == "failed" and "Interrupted" in v.last_error
    a = attempts(vid)[0]
    assert a.error_code == "interrupted" and a.finished_at is not None
    assert posts("api.linkedin.com") == []  # recovery never re-sends
    r = client.post(f"/api/variants/{vid}/retry", json={}, headers=hh)
    assert r.status_code == 409 and "may already be on the platform" in r.json()["detail"]
    ok = client.post(f"/api/variants/{vid}/retry", json={"confirm_not_posted": True}, headers=hh)
    assert ok.status_code == 200 and get_v(vid).status == "published"


def test_recent_publishing_is_not_treated_as_stuck(client):
    hh, wid = world(client)
    acct = mk_account(wid)
    vid = mk_variant(wid, status="publishing", social_account_id=acct)
    assert tick() == {}
    assert get_v(vid).status == "publishing"


def test_facebook_text_and_photo_instagram_container_flow(client, monkeypatch):
    hh, wid = world(client)
    resume(client, hh)
    monkeypatch.setattr(get_settings(), "public_media_base_url", "https://tunnel.example")
    fb, ig = mk_account(wid, "facebook"), mk_account(wid, "instagram")
    text_v = mk_variant(wid, "facebook", body="Plain Facebook post.")
    sched(client, hh, text_v, fb, datetime.now(UTC) + timedelta(minutes=1))
    img = upload(client, hh, jpeg(1080, 1080)).json()
    fb_img = mk_variant(wid, "facebook", body="With a photo.")
    client.put(f"/api/variants/{fb_img}/media", json={"media_ids": [img["id"]]}, headers=hh)
    sched(client, hh, fb_img, fb, datetime.now(UTC) + timedelta(minutes=1))
    ig_v = mk_variant(wid, "instagram", body="Insta caption.", hashtags=["ai"])
    client.put(f"/api/variants/{ig_v}/media", json={"media_ids": [img["id"]]}, headers=hh)
    r = sched(client, hh, ig_v, ig, datetime.now(UTC) + timedelta(minutes=1))
    assert r.status_code == 200, r.text
    assert run_due(2) == {"published": 3}
    assert (
        get_v(text_v).platform_post_id == "page_1" and get_v(fb_img).platform_post_id == "page_ph1"
    )
    assert len(posts("/photos")) == 1 and b"filename" in posts("/photos")[0][2]
    container, publish = posts("/media")[0], posts("/media_publish")[0]
    assert b"tunnel.example%2Fapi%2Fpublic-media%2F" in container[2]  # form-encoded URL
    assert b"creation_id=container-1" in publish[2]
    assert get_v(ig_v).platform_post_id == "ig_1"
    assert "tok-SECRET" not in str([a.error_message + a.response_excerpt for a in attempts(ig_v)])


def test_linkedin_image_upload_flow(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    m = upload(client, hh, png(1200, 630), alt_text="Diagram").json()
    vid = mk_variant(wid)
    client.put(f"/api/variants/{vid}/media", json={"media_ids": [m["id"]]}, headers=hh)
    sched(client, hh, vid, acct, datetime.now(UTC) + timedelta(minutes=1))
    assert run_due(2) == {"published": 1}
    kinds = [(c[0], c[1].split("/")[-1].split("?")[0]) for c in NET["calls"]]
    assert kinds[:3] == [("POST", "images"), ("PUT", "u"), ("POST", "posts")]
    assert (
        b"urn:li:image:1" in posts("/rest/posts")[0][2] and b"Diagram" in posts("/rest/posts")[0][2]
    )


def test_public_media_endpoint_is_gated(client, monkeypatch):
    hh, wid = world(client)
    m = upload(client, hh, jpeg(500, 500)).json()
    with SessionLocal() as db:
        a = db.get(MediaAsset, m["id"])
        a.public_token = "tok123"
        db.commit()
    assert client.get("/api/public-media/tok123").status_code == 404  # disabled by default
    monkeypatch.setattr(get_settings(), "public_media_base_url", "https://t.example")
    assert client.get("/api/public-media/tok123").status_code == 200
    assert client.get("/api/public-media/wrong").status_code == 404


def test_fallback_manual_publish_is_recorded(client):
    hh, wid = world(client)
    mk_account(wid, "linkedin", mode="fallback", status="fallback")
    vid = mk_variant(wid)
    r = client.post(
        f"/api/variants/{vid}/mark-published", json={"note": "Posted by hand"}, headers=hh
    )
    assert r.status_code == 200 and r.json()["status"] == "published"
    a = attempts(vid)[0]
    assert a.outcome == "success" and a.error_code == "manual"
    assert client.post(f"/api/variants/{vid}/retry", json={}, headers=hh).status_code == 409


def test_calendar_queue_history_and_history_is_kept(client):
    hh, wid = world(client)
    resume(client, hh)
    acct = mk_account(wid)
    vid = mk_variant(wid, title="Cal post")
    when = datetime.now(UTC) + timedelta(days=1)
    sched(client, hh, vid, acct, when)
    start, end = (when - timedelta(hours=1)).isoformat(), (when + timedelta(hours=1)).isoformat()
    cal = client.get("/api/calendar", params={"start": start, "end": end}, headers=hh).json()
    assert [(e["title"], e["status"], e["platform"]) for e in cal] == [
        ("Cal post", "scheduled", "linkedin")
    ]
    assert (
        client.get(
            "/api/calendar", params={"start": start, "end": end, "platform": "x"}, headers=hh
        ).json()
        == []
    )
    assert [e["variant"]["id"] for e in client.get("/api/publishing/queue", headers=hh).json()] == [
        vid
    ]
    assert client.get("/api/review-queue", headers=hh).json() == []
    run_due(60 * 24 + 5)
    h = client.get("/api/publishing/history", headers=hh).json()
    assert h[0]["outcome"] == "success" and h[0]["title"] == "Cal post"
    assert client.get("/api/publishing/history?outcome=skipped", headers=hh).json() == []
    item = _item_of(vid)
    # Published content is archived (hidden from Drafts), never deleted: history is kept.
    assert client.delete(f"/api/content/{item}", headers=hh).status_code == 204
    assert client.get(f"/api/content/{item}", headers=hh).status_code == 200
    assert item not in [i["id"] for i in client.get("/api/content", headers=hh).json()]
    assert client.get("/api/publishing/history", headers=hh).json()[0]["outcome"] == "success"


def test_scheduler_wiring(client, monkeypatch):
    assert start_scheduler() is None  # disabled under test
    monkeypatch.setattr(get_settings(), "scheduler_enabled", True)
    s = start_scheduler()
    try:
        assert s is not None and s.get_job("publish-tick") is not None
    finally:
        s.shutdown(wait=False)
