"""Engagement: unified inbox, classification, reply drafts and guarded sending.

Rules (AGENTS.md automation safety):
- Official platform APIs only; a platform that will not share comments reads Unavailable with a
  reason, nothing is scraped or guessed.
- Nothing is ever sent without the user approving that exact reply text. There is no auto-reply.
- Replies only answer messages people sent us. BrandPilot never starts a conversation.
- A stored platform reply id is never sent again; sending is claimed atomically; every outcome
  is recorded; a per-account hourly cap prevents bursts.
- Intent labels are rule-based guesses and are labelled that way; the user can correct them.
"""

import logging
import re
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.ai.base import AIProvider, AIUnavailable
from app.ai.replies import PROMPT_VERSION, REPLY_MAX, build_prompts, parse
from app.core.config import get_settings
from app.core.crypto import CryptoNotConfigured, decrypt
from app.integrations.base import AccountInfo, AdapterError, ReplyTarget, TokenSet
from app.integrations.registry import get_adapter
from app.models import (
    AccountToken,
    BrandProfile,
    InboxItem,
    InboxSyncState,
    PostVariant,
    Reply,
    SocialAccount,
    User,
    VerifiedFact,
    Workspace,
)
from app.services.studio import NUMERIC_CLAIM_RE, SENSITIVE_RE, record_usage
from app.services.workspaces import audit

log = logging.getLogger("brandpilot.inbox")

INTENTS = ("question", "lead_signal", "complaint", "praise", "spam", "other")
STATUSES = ("new", "replied", "ignored", "resolved")
KINDS = ("comment", "mention", "message")
POST_WINDOW_DAYS = 14
MAX_POSTS_PER_SYNC = 25

LEAD_RE = re.compile(
    r"\b(how much|pric(e|es|ing)|quote|cost|charge|rates?|hire|hiring you|available|availability|"
    r"interested in|work(ing)? with (you|us)|proposal|budget|"
    r"can you (build|design|help|make|do)|looking for (a|an|someone)|need (a|an|someone|help))\b",
    re.I,
)
SPAM_RE = re.compile(
    r"\b(follow (me|back)|check (out )?my (profile|page|bio)|dm (me )?for (promo|collab)|"
    r"crypto|forex|whatsapp|telegram|earn \$|click (the )?link|free followers|"
    r"investment opportunity|giveaway winner)\b",
    re.I,
)
COMPLAINT_RE = re.compile(
    r"\b(refund|scam|fraud|terrible|awful|worst|disappointed|not working|doesn'?t work|broken|"
    r"rude|unacceptable|never again|waste of)\b",
    re.I,
)
PRAISE_RE = re.compile(
    r"\b(thank(s| you)|great|love (this|it)|awesome|amazing|helpful|well done|congrat\w*|"
    r"nice (post|work)|brilliant)\b",
    re.I,
)
QUESTION_RE = re.compile(r"\?|^\s*(how|what|why|can|do|does|is|are|where|when|which)\b", re.I)
SERIOUS_RE = re.compile(
    r"\b(legal|lawyer|attorney|sue|lawsuit|chargeback|refund|scam|fraud|police|harass\w*)\b", re.I
)
URL_RE = re.compile(r"https?://[^\s)]+|www\.[^\s)]+", re.I)
COMMITMENT_RE = re.compile(
    r"\b(guarantee[sd]?|promise|free of charge|discount|by (monday|tuesday|wednesday|thursday|"
    r"friday|tomorrow|next week|end of (the )?(day|week|month)))\b|\$\s?\d|\b\d+\s?(usd|eur|gbp)\b",
    re.I,
)


class InboxError(Exception):
    """Safe to show to the user."""


def now_utc() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo else dt.replace(tzinfo=UTC)


# ================================================================== classification
def classify(body: str) -> dict:
    """Cheap, explainable rules (no AI cost on sync). Returns intent, priority and flags."""
    flags: list[str] = []
    urls = URL_RE.findall(body)
    if SPAM_RE.search(body) or len(urls) >= 2:
        return {"intent": "spam", "priority": "normal", "flags": ["Looks like spam"]}
    serious = bool(SERIOUS_RE.search(body))
    if serious:
        flags.append("Mentions a legal, refund or fraud topic. Handle personally.")
    if COMPLAINT_RE.search(body):
        intent = "complaint"
    elif LEAD_RE.search(body):
        intent = "lead_signal"
    elif QUESTION_RE.search(body):
        intent = "question"
    elif PRAISE_RE.search(body):
        intent = "praise"
    else:
        intent = "other"
    high = intent in ("lead_signal", "complaint") or serious
    return {"intent": intent, "priority": "high" if high else "normal", "flags": flags}


# ================================================================== sync
def _token(db: Session, acct: SocialAccount) -> TokenSet | None:
    row = db.scalar(select(AccountToken).where(AccountToken.social_account_id == acct.id))
    if row is None:
        return None
    return TokenSet(
        access_token=decrypt(row.access_token_enc),
        refresh_token=decrypt(row.refresh_token_enc) if row.refresh_token_enc else None,
        expires_at=_aware(row.expires_at),
        scopes=list(row.scopes or []),
    )


def _state(db: Session, ws_id: str, acct: SocialAccount) -> InboxSyncState:
    st = db.scalar(select(InboxSyncState).where(InboxSyncState.social_account_id == acct.id))
    if st is None:
        st = InboxSyncState(workspace_id=ws_id, social_account_id=acct.id)
        db.add(st)
        db.flush()
    return st


def _tracked_posts(
    db: Session, ws_id: str, acct: SocialAccount, now: datetime
) -> list[PostVariant]:
    return list(
        db.scalars(
            select(PostVariant)
            .where(
                PostVariant.workspace_id == ws_id,
                PostVariant.social_account_id == acct.id,
                PostVariant.status == "published",
                PostVariant.platform_post_id.is_not(None),
                PostVariant.published_at >= now - timedelta(days=POST_WINDOW_DAYS),
            )
            .order_by(PostVariant.published_at.desc())
            .limit(MAX_POSTS_PER_SYNC)
        )
    )


def sync_inbox(
    db: Session, ws: Workspace, now: datetime | None = None, force: bool = False
) -> dict:
    """Pull new comments and mentions. Read-only against the platforms and safe to repeat:
    items are de-duplicated on (workspace, platform, external id)."""
    now = now or now_utc()
    summary: dict = {"accounts": 0, "new_items": 0, "errors": [], "skipped": [], "unavailable": []}
    accounts = db.scalars(
        select(SocialAccount).where(
            SocialAccount.workspace_id == ws.id,
            SocialAccount.mode == "api",
            SocialAccount.status == "connected",
        )
    ).all()
    for acct in accounts:
        label = f"{acct.platform} {acct.handle}".strip()
        st = _state(db, ws.id, acct)
        if acct.next_allowed_at and _aware(acct.next_allowed_at) > now:
            summary["skipped"].append(f"{label}: waiting out a rate limit")
            continue
        last = _aware(st.last_synced_at)
        if last and now - last < timedelta(minutes=2 if force else 10):
            summary["skipped"].append(f"{label}: synced moments ago")
            continue
        try:
            token = _token(db, acct)
        except CryptoNotConfigured as exc:
            summary["errors"].append(f"{label}: {exc}")
            continue
        if token is None:
            summary["errors"].append(f"{label}: no stored credentials; reconnect")
            continue
        adapter = get_adapter(acct.platform)
        missing = [s for s in adapter.read_scopes if s not in token.scopes]
        if missing:
            st.unavailable_reason = "needs_scope"
            st.detail = (
                f"Reading comments needs the {', '.join(missing)} permission. Enable "
                "META_REQUEST_ENGAGEMENT_SCOPES (Meta) or reconnect the account with it granted."
            )
            st.last_synced_at, st.last_new_items = now, 0
            summary["unavailable"].append(
                {"platform": acct.platform, "reason": "needs_scope", "detail": st.detail}
            )
            db.commit()
            continue
        info = AccountInfo(acct.external_id, acct.handle, acct.display_name, acct.capabilities)
        posts = _tracked_posts(db, ws.id, acct, now)
        by_post = {v.platform_post_id: v.id for v in posts}
        try:
            res = adapter.fetch_inbox(info, token, list(by_post), st.cursor)
        except AdapterError as exc:
            db.rollback()
            if exc.status_code == 401:
                acct.status, acct.status_detail = (
                    "expired",
                    "The platform rejected the token. Reconnect.",
                )
            elif exc.status_code == 429:
                acct.next_allowed_at = now + timedelta(seconds=exc.retry_after or 900)
            st = _state(db, ws.id, acct)
            st.unavailable_reason, st.detail = "error", str(exc)[:300]
            summary["errors"].append(f"{label}: {exc}")
            db.commit()
            continue
        summary["accounts"] += 1
        st.last_synced_at = now
        st.unavailable_reason = res.unavailable
        st.detail = res.detail if res.unavailable else ""
        if res.unavailable:
            summary["unavailable"].append(
                {"platform": acct.platform, "reason": res.unavailable, "detail": res.detail}
            )
            st.last_new_items = 0
            db.commit()
            continue
        created: dict[str, InboxItem] = {}
        for m in res.items:
            if m.external_id in created:
                continue  # the platform listed it twice in one response
            exists = db.scalar(
                select(InboxItem.id).where(
                    InboxItem.workspace_id == ws.id,
                    InboxItem.platform == acct.platform,
                    InboxItem.external_id == m.external_id,
                )
            )
            if exists:
                continue
            c = classify(m.body)
            created[m.external_id] = InboxItem(
                workspace_id=ws.id,
                social_account_id=acct.id,
                platform=acct.platform,
                source="platform",
                kind=m.kind if m.kind in KINDS else "comment",
                external_id=m.external_id,
                parent_external_id=m.parent_external_id,
                post_variant_id=by_post.get(m.parent_external_id),
                author_external_id=m.author_id,
                author_handle=m.author_handle,
                author_name=m.author_name,
                body=m.body,
                platform_created_at=m.created_at,
                intent=c["intent"],
                priority=c["priority"],
                flags=c["flags"],
            )
        # A reply to a comment belongs to the same post as its parent. Resolve parents that
        # arrived in this batch (in any order) or earlier, up to a few levels deep.
        for _ in range(3):
            for it in created.values():
                if it.post_variant_id or not it.parent_external_id:
                    continue
                parent = created.get(it.parent_external_id) or db.scalar(
                    select(InboxItem).where(
                        InboxItem.workspace_id == ws.id,
                        InboxItem.platform == acct.platform,
                        InboxItem.external_id == it.parent_external_id,
                    )
                )
                if parent is not None:
                    it.post_variant_id = parent.post_variant_id
        db.add_all(created.values())
        new = len(created)
        st.cursor = res.cursor or st.cursor
        st.last_new_items = new
        summary["new_items"] += new
        db.commit()
    return summary


def last_synced(db: Session, ws: Workspace) -> datetime | None:
    return db.scalar(
        select(func.max(InboxSyncState.last_synced_at)).where(InboxSyncState.workspace_id == ws.id)
    )


# ================================================================== manual logging
def log_manual(
    db: Session,
    user: User,
    ws: Workspace,
    *,
    platform: str,
    kind: str,
    author_name: str,
    author_handle: str,
    body: str,
    post_variant_id: str | None = None,
    received_at: datetime | None = None,
) -> InboxItem:
    """For things no API shows us (a DM, an email, a comment on a platform we cannot read)."""
    if post_variant_id:
        v = db.scalar(
            select(PostVariant).where(
                PostVariant.id == post_variant_id, PostVariant.workspace_id == ws.id
            )
        )
        if v is None:
            raise InboxError("That post does not belong to this workspace.")
    c = classify(body)
    item = InboxItem(
        workspace_id=ws.id,
        platform=platform,
        source="manual",
        kind=kind,
        external_id=f"manual:{uuid.uuid4()}",
        post_variant_id=post_variant_id,
        author_handle=author_handle,
        author_name=author_name or author_handle,
        body=body,
        platform_created_at=received_at,
        intent=c["intent"],
        priority=c["priority"],
        flags=c["flags"],
    )
    db.add(item)
    db.flush()
    audit(db, user, ws.id, "inbox.log", "inbox_item", item.id, {"platform": platform})
    db.commit()
    return item


# ================================================================== reply evaluation
def evaluate_reply(db: Session, ws_id: str, item: InboxItem, body: str, claims: list[dict]) -> dict:
    """Claim check and risk classification for a reply. `claims` are {text, fact_id}."""
    active = {
        f.id: f.statement
        for f in db.scalars(
            select(VerifiedFact).where(
                VerifiedFact.workspace_id == ws_id, VerifiedFact.is_active.is_(True)
            )
        )
    }
    resolved, flags = [], []
    for c in claims:
        fid = c.get("fact_id")
        ok = bool(fid and fid in active)
        resolved.append(
            {
                "text": c["text"],
                "fact_id": fid if ok else None,
                "fact_statement": active.get(fid) if ok else None,
                "verified": ok,
            }
        )
        if not ok:
            flags.append(f"Unverified claim: “{c['text']}”")
    profile = db.scalar(select(BrandProfile).where(BrandProfile.workspace_id == ws_id))
    for b in [b for b in (profile.banned_topics if profile else []) if b.strip()]:
        if re.search(rf"\b{re.escape(b)}\b", body, re.I):
            flags.append(f"Mentions banned topic: {b}")
    if SENSITIVE_RE.search(body):
        flags.append("Contains sensitive wording (legal, guarantee, political or similar)")
    all_verified = bool(resolved) and all(c["verified"] for c in resolved)
    if NUMERIC_CLAIM_RE.search(body) and not all_verified:
        flags.append("Contains figures that are not backed by a verified fact")
    if COMMITMENT_RE.search(body):
        flags.append("Mentions a price, deadline or promise. Check it is true before sending.")
    allowed_links = " ".join(profile.links if profile else [])
    for url in URL_RE.findall(body):
        if url.rstrip(".,") not in allowed_links:
            flags.append(f"Contains a link that is not in your brand profile: {url[:60]}")
            break
    limit = REPLY_MAX[item.platform]
    problems = []
    if not body.strip():
        problems.append("The reply is empty.")
    if len(body) > limit:
        problems.append(f"Over the {limit} character limit by {len(body) - limit}.")
    if flags:
        importance = "sensitive"
    elif item.intent in ("lead_signal", "complaint") or item.priority == "high" or resolved:
        importance = "important"
    else:
        importance = "routine"
    return {"claims": resolved, "flags": flags, "importance": importance, "problems": problems}


def problems_for(item: InboxItem, reply: Reply) -> list[str]:
    out = []
    limit = REPLY_MAX[item.platform]
    if not reply.body.strip():
        out.append("The reply is empty.")
    if len(reply.body) > limit:
        out.append(f"Over the {limit} character limit by {len(reply.body) - limit}.")
    return out


def active_reply(db: Session, item: InboxItem) -> Reply | None:
    return db.scalar(
        select(Reply)
        .where(Reply.inbox_item_id == item.id, Reply.status.in_(("draft", "approved", "failed")))
        .order_by(Reply.created_at.desc())
        .limit(1)
    )


def _store_draft(
    db: Session,
    ws_id: str,
    item: InboxItem,
    body: str,
    source: str,
    claims: list[dict],
    meta: dict,
    reply: Reply | None = None,
) -> Reply:
    ev = evaluate_reply(db, ws_id, item, body, claims)
    if reply is None:
        reply = Reply(inbox_item_id=item.id, workspace_id=ws_id)
        db.add(reply)
    reply.body = body
    reply.source = source
    reply.claims = ev["claims"]
    reply.flags = list(ev["flags"])
    reply.importance = ev["importance"]
    reply.status = "draft"  # any change resets approval
    reply.acknowledged_flags = []
    reply.approved_by, reply.approved_at = None, None
    reply.last_error, reply.outcome_unknown = "", False
    reply.ai_metadata = meta
    return reply


def create_manual_reply(
    db: Session, user: User, ws: Workspace, item: InboxItem, body: str
) -> Reply:
    if item.intent == "spam":
        raise InboxError("This looks like spam. BrandPilot does not draft replies to spam.")
    if active_reply(db, item):
        raise InboxError("This message already has a reply in progress. Edit or send it.")
    r = _store_draft(db, ws.id, item, body.strip(), "user", [], {})
    db.flush()
    audit(db, user, ws.id, "reply.draft", "reply", r.id, {"source": "user"})
    db.commit()
    return r


def edit_reply(db: Session, user: User, ws: Workspace, reply: Reply, body: str) -> Reply:
    if reply.status in ("sent", "sending"):
        raise InboxError("This reply was already sent.")
    item = db.get(InboxItem, reply.inbox_item_id)
    # Claims from the AI no longer match edited text, so they are re-checked as stored.
    stored = [{"text": c["text"], "fact_id": c.get("fact_id")} for c in reply.claims]
    _store_draft(db, ws.id, item, body.strip(), reply.source, stored, reply.ai_metadata, reply)
    audit(db, user, ws.id, "reply.edit", "reply", reply.id)
    db.commit()
    return reply


def delete_reply(db: Session, user: User, ws: Workspace, reply: Reply) -> None:
    if reply.status in ("sent", "sending"):
        raise InboxError("A sent reply cannot be deleted.")
    audit(db, user, ws.id, "reply.delete", "reply", reply.id)
    db.delete(reply)
    db.commit()


# ================================================================== AI suggestion
def suggest_reply(
    db: Session,
    user: User,
    ws: Workspace,
    provider: AIProvider,
    item: InboxItem,
    instruction: str = "",
    replace: bool = False,
) -> Reply:
    if item.intent == "spam":
        raise InboxError("This looks like spam. BrandPilot does not draft replies to spam.")
    existing = active_reply(db, item)
    if existing and not replace:
        raise InboxError("This message already has a reply in progress.")
    post_text = ""
    if item.post_variant_id:
        v = db.get(PostVariant, item.post_variant_id)
        post_text = (v.body if v else "")[:600]
    earlier = [
        i.body[:200]
        for i in db.scalars(
            select(InboxItem)
            .where(
                InboxItem.workspace_id == ws.id,
                InboxItem.platform == item.platform,
                InboxItem.author_handle == item.author_handle,
                InboxItem.id != item.id,
            )
            .order_by(InboxItem.created_at.desc())
            .limit(3)
        )
        if item.author_handle
    ]
    system, prompt, refs = build_prompts(
        db, ws.id, item, post_text=post_text, earlier=earlier, instruction=instruction
    )
    try:
        res = provider.generate(system, prompt, max_tokens=800)
    except AIUnavailable:
        record_usage(db, user, ws, "reply_suggestion", provider, None, PROMPT_VERSION)
        raise
    record_usage(db, user, ws, "reply_suggestion", provider, res, PROMPT_VERSION)
    sug = parse(res.text)  # raises GenerationError with a message safe to show
    claims = []
    for c in sug.claims:
        f = refs.get(c.get("fact") or "")
        claims.append({"text": c["text"], "fact_id": f.id if f else None})
    meta = {
        "provider": get_settings().ai_provider,
        "model": res.model,
        "prompt_version": PROMPT_VERSION,
        "input_tokens": res.input_tokens,
        "output_tokens": res.output_tokens,
        "generated_at": now_utc().isoformat(),
        "needs_human": sug.needs_human,
        "reason": sug.reason,
    }
    reply = _store_draft(db, ws.id, item, sug.text, "ai", claims, meta, existing)
    if sug.needs_human:
        reply.flags = [
            *reply.flags,
            f"The AI asked for your judgment: {sug.reason or 'it could not answer safely'}",
        ]
        reply.importance = "sensitive"
    db.flush()
    audit(db, user, ws.id, "reply.suggest", "reply", reply.id, {"item": item.id})
    db.commit()
    return reply


# ================================================================== approve and send
def approve_reply(
    db: Session, user: User, ws: Workspace, reply: Reply, acknowledged: list[str]
) -> Reply:
    item = db.get(InboxItem, reply.inbox_item_id)
    if reply.status in ("sent", "sending"):
        raise InboxError("This reply was already sent.")
    probs = problems_for(item, reply)
    if probs:
        raise InboxError(probs[0])
    missing = [f for f in reply.flags if f not in acknowledged]
    if missing:
        raise InboxError(f"Acknowledge every review flag first ({len(missing)} left).")
    reply.status = "approved"
    reply.acknowledged_flags = list(acknowledged)
    reply.approved_by, reply.approved_at = user.id, now_utc()
    audit(db, user, ws.id, "reply.approve", "reply", reply.id, {"importance": reply.importance})
    db.commit()
    return reply


def _hourly_count(db: Session, acct_id: str, now: datetime) -> int:
    return (
        db.scalar(
            select(func.count())
            .select_from(Reply)
            .join(InboxItem, InboxItem.id == Reply.inbox_item_id)
            .where(
                InboxItem.social_account_id == acct_id,
                Reply.sent_via == "platform",
                Reply.sent_at >= now - timedelta(hours=1),
            )
        )
        or 0
    )


def send_reply(
    db: Session,
    user: User,
    ws: Workspace,
    reply: Reply,
    confirm_unknown: bool = False,
    now: datetime | None = None,
) -> Reply:
    now = now or now_utc()
    item = db.get(InboxItem, reply.inbox_item_id)
    if reply.platform_reply_id or reply.status in ("sent", "sending"):
        raise InboxError("This reply was already sent.")
    if reply.status == "failed" and reply.outcome_unknown and not confirm_unknown:
        raise InboxError(
            "The last attempt may have gone through. Check the platform, then confirm to retry."
        )
    if reply.status not in ("approved", "failed"):
        raise InboxError("Approve this exact reply before sending.")
    if reply.status == "failed" and not reply.approved_at:
        raise InboxError("Approve this exact reply before sending.")
    if item.source != "platform" or not item.social_account_id:
        raise InboxError("This message was logged by hand. Send it yourself, then mark it sent.")
    acct = db.get(SocialAccount, item.social_account_id)
    if acct is None or acct.status != "connected" or acct.mode != "api":
        raise InboxError("The account is not connected. Reconnect it in Accounts first.")
    if acct.next_allowed_at and _aware(acct.next_allowed_at) > now:
        raise InboxError("The platform asked us to wait. Try again later.")
    cap = get_settings().reply_hourly_limit
    if _hourly_count(db, acct.id, now) >= cap:
        raise InboxError(f"Hourly reply limit reached ({cap}). This protects the account.")
    adapter = get_adapter(acct.platform)
    missing = [s for s in adapter.reply_scopes if s not in (_scopes(db, acct))]
    if missing:
        raise InboxError(
            f"Replying needs the {', '.join(missing)} permission. Reconnect with it granted."
        )
    # Atomic claim: only one worker or click can move approved/failed -> sending.
    claimed = db.execute(
        update(Reply)
        .where(
            Reply.id == reply.id,
            Reply.status.in_(("approved", "failed")),
            Reply.platform_reply_id.is_(None),
        )
        .values(status="sending")
    ).rowcount
    db.commit()
    if claimed != 1:
        raise InboxError("This reply is already being sent.")
    db.refresh(reply)
    try:
        token = _token(db, acct)
        if token is None:
            raise InboxError("No stored credentials. Reconnect the account.")
        info = AccountInfo(acct.external_id, acct.handle, acct.display_name, acct.capabilities)
        res = adapter.reply(
            info,
            token,
            ReplyTarget(item.kind, item.external_id, item.parent_external_id),
            reply.body,
        )
    except InboxError as exc:
        reply.status, reply.last_error = "approved", str(exc)
        db.commit()
        raise
    except CryptoNotConfigured as exc:
        reply.status, reply.last_error = "approved", str(exc)
        db.commit()
        raise InboxError(str(exc)) from exc
    except AdapterError as exc:
        if exc.status_code == 401:
            acct.status, acct.status_detail = (
                "expired",
                "The platform rejected the token. Reconnect.",
            )
        elif exc.status_code == 429:
            acct.next_allowed_at = now + timedelta(seconds=exc.retry_after or 900)
        reply.status, reply.last_error = "failed", str(exc)[:500]
        reply.outcome_unknown = exc.status_code is None or exc.status_code >= 500
        audit(db, user, ws.id, "reply.send_failed", "reply", reply.id, {"error": str(exc)[:200]})
        db.commit()
        return reply
    except Exception as exc:  # network failure: we cannot know whether it was posted
        log.exception("reply send crashed for %s", reply.id)
        reply.status, reply.outcome_unknown = "failed", True
        reply.last_error = f"Unexpected error ({type(exc).__name__}). The outcome is unknown."
        db.commit()
        return reply
    reply.status, reply.platform_reply_id = "sent", res.id
    reply.sent_via, reply.sent_at = "platform", now
    reply.last_error, reply.outcome_unknown = "", False
    item.status, item.replied_at = "replied", now
    audit(db, user, ws.id, "reply.send", "reply", reply.id, {"platform": acct.platform})
    db.commit()
    return reply


def _scopes(db: Session, acct: SocialAccount) -> list[str]:
    row = db.scalar(select(AccountToken).where(AccountToken.social_account_id == acct.id))
    return list(row.scopes or []) if row else []


def mark_sent_manually(
    db: Session, user: User, ws: Workspace, reply: Reply, now: datetime | None = None
) -> Reply:
    """The user sent this themselves (a DM, or a platform we cannot reply on)."""
    if reply.status in ("sent", "sending"):
        raise InboxError("This reply was already marked as sent.")
    item = db.get(InboxItem, reply.inbox_item_id)
    now = now or now_utc()
    reply.status, reply.sent_via, reply.sent_at = "sent", "manual", now
    reply.last_error, reply.outcome_unknown = "", False
    item.status, item.replied_at = "replied", now
    audit(db, user, ws.id, "reply.mark_sent", "reply", reply.id)
    db.commit()
    return reply


def set_item(
    db: Session,
    user: User,
    ws: Workspace,
    item: InboxItem,
    *,
    status: str | None = None,
    intent: str | None = None,
) -> InboxItem:
    if status is not None:
        if status not in STATUSES:
            raise InboxError("Unknown status.")
        item.status = status
    if intent is not None:
        if intent not in INTENTS:
            raise InboxError("Unknown intent.")
        item.intent, item.intent_source = intent, "user"
        item.priority = "high" if intent in ("lead_signal", "complaint") else "normal"
    audit(
        db, user, ws.id, "inbox.update", "inbox_item", item.id, {"status": status, "intent": intent}
    )
    db.commit()
    return item
