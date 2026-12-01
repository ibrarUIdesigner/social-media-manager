"""Media library: safe storage, content sniffing, header metadata, per-platform checks.

Images are compressed on upload (services/compress.py); dimensions come from file headers.
Video duration and size come
from the MP4 container. Thumbnails need ffmpeg and are not generated (shown as Unavailable)."""

import re
import struct
import uuid
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import BASE_DIR, get_settings
from app.models import MediaAsset, PostVariant, User, VariantMedia, Workspace
from app.services.compress import compress_image
from app.services.workspaces import audit

CATEGORIES = (
    "brand_graphics",
    "agency_graphics",
    "portfolio_screenshots",
    "project_videos",
    "carousels",
    "infographics",
    "logos",
    "templates",
    "generated",
    "uploaded",
)
MAX_IMAGE = 10 * 1024 * 1024
MAX_VIDEO = 100 * 1024 * 1024
EXT = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
}


class MediaError(Exception):
    """User-presentable validation failure."""


def media_root() -> Path:
    s = get_settings()
    return Path(s.media_dir) if s.media_dir else BASE_DIR / "storage"


def path_of(a: MediaAsset) -> Path:
    root = media_root().resolve()
    p = (root / a.storage_key).resolve()
    if root not in p.parents:  # never serve anything outside the media root
        raise MediaError("Invalid storage path")
    return p


def _jpeg_size(f) -> tuple[int, int] | None:
    f.seek(2)
    while True:
        b = f.read(1)
        if not b:
            return None
        if b != b"\xff":
            continue
        m = f.read(1)
        while m == b"\xff":
            m = f.read(1)
        if not m:
            return None
        code = m[0]
        if code in (0xD8, 0x01) or 0xD0 <= code <= 0xD7:
            continue
        seg = f.read(2)
        if len(seg) < 2:
            return None
        (length,) = struct.unpack(">H", seg)
        if 0xC0 <= code <= 0xCF and code not in (0xC4, 0xC8, 0xCC):
            data = f.read(5)
            if len(data) < 5:
                return None
            h, w = struct.unpack(">HH", data[1:5])
            return w, h
        f.seek(length - 2, 1)


def _mp4_info(path: Path) -> tuple[int | None, int | None, float | None]:
    """(width, height, duration_seconds) from moov/mvhd and the first video tkhd."""
    width = height = duration = None
    size = path.stat().st_size

    def walk(f, start: int, end: int, depth: int = 0) -> None:
        nonlocal width, height, duration
        pos = start
        while pos + 8 <= end:
            f.seek(pos)
            hdr = f.read(8)
            if len(hdr) < 8:
                return
            bsize, btype = struct.unpack(">I4s", hdr)
            header_len = 8
            if bsize == 1:
                bsize = struct.unpack(">Q", f.read(8))[0]
                header_len = 16
            elif bsize == 0:
                bsize = end - pos
            if bsize < header_len:
                return
            body = pos + header_len
            if btype in (b"moov", b"trak", b"mdia") and depth < 4:
                walk(f, body, pos + bsize, depth + 1)
            elif btype == b"mvhd":
                f.seek(body)
                ver = f.read(1)[0]
                f.seek(body + (20 if ver == 1 else 12))
                if ver == 1:
                    scale, dur = struct.unpack(">IQ", f.read(12))
                else:
                    scale, dur = struct.unpack(">II", f.read(8))
                if scale:
                    duration = dur / scale
            elif btype == b"tkhd" and width is None:
                f.seek(pos + bsize - 8)
                w, h = struct.unpack(">II", f.read(8))
                if w and h:
                    width, height = w >> 16, h >> 16
            pos += bsize

    with path.open("rb") as f:
        walk(f, 0, size)
    return width, height, duration


def sniff(path: Path) -> tuple[str, int | None, int | None, float | None]:
    """Detect the real type from content (never trust the extension or Content-Type)."""
    with path.open("rb") as f:
        head = f.read(32)
        if head.startswith(b"\x89PNG\r\n\x1a\n"):
            f.seek(16)
            w, h = struct.unpack(">II", f.read(8))
            return "image/png", w, h, None
        if head[:6] in (b"GIF87a", b"GIF89a"):
            w, h = struct.unpack("<HH", head[6:10])
            return "image/gif", w, h, None
        if head.startswith(b"\xff\xd8"):
            size = _jpeg_size(f)
            return "image/jpeg", *(size or (None, None)), None
        if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
            f.seek(12)
            chunk = f.read(4)
            f.seek(24 if chunk == b"VP8X" else 20)
            if chunk == b"VP8X":
                d = f.read(6)
                return (
                    "image/webp",
                    1 + int.from_bytes(d[0:3], "little"),
                    1 + int.from_bytes(d[3:6], "little"),
                    None,
                )
            f.seek(26 if chunk == b"VP8 " else 21)
            d = f.read(4)
            if chunk == b"VP8 ":
                w, h = struct.unpack("<HH", d)
                return "image/webp", w & 0x3FFF, h & 0x3FFF, None
            bits = int.from_bytes(d, "little")
            return "image/webp", (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1, None
        if head[4:8] == b"ftyp":
            brand = head[8:12]
            w, h, dur = _mp4_info(path)
            return ("video/quicktime" if brand == b"qt  " else "video/mp4"), w, h, dur
    raise MediaError("Unsupported file. Allowed: PNG, JPEG, GIF, WebP images and MP4/MOV video.")


def save_upload(
    db: Session,
    user: User,
    ws: Workspace,
    fileobj,
    filename: str,
    category: str,
    alt_text: str,
    tags: list[str],
) -> MediaAsset:
    if category not in CATEGORIES:
        raise MediaError("Unknown category")
    key_dir = media_root() / ws.id
    key_dir.mkdir(parents=True, exist_ok=True)
    tmp = key_dir / f".upload-{uuid.uuid4().hex}"
    total = 0
    try:
        with tmp.open("wb") as out:
            while chunk := fileobj.read(1024 * 1024):
                total += len(chunk)
                if total > MAX_VIDEO:
                    raise MediaError("File is too large (video limit 100 MB, images 10 MB).")
                out.write(chunk)
        if total == 0:
            raise MediaError("The file is empty.")
        mime, w, h, dur = sniff(tmp)
        if mime.startswith("image/") and total > MAX_IMAGE:
            raise MediaError("Image is too large (limit 10 MB).")
        saved = {}
        if mime in ("image/jpeg", "image/png", "image/webp"):
            c = compress_image(tmp)
            if c.changed:
                saved = {"original_bytes": c.original_bytes}
                total = c.new_bytes
                mime, w, h, dur = sniff(tmp)
        key = f"{ws.id}/{uuid.uuid4().hex}{EXT[mime]}"
        tmp.replace(media_root() / key)
    except Exception:
        tmp.unlink(missing_ok=True)
        raise
    name = re.sub(r"[^\w.\- ]", "_", Path(filename or "upload").name)[:200] or "upload"
    a = MediaAsset(
        workspace_id=ws.id,
        category=category,
        original_name=name,
        storage_key=key,
        mime_type=mime,
        size_bytes=total,
        width=w,
        height=h,
        duration_seconds=dur,
        alt_text=alt_text,
        tags=tags,
    )
    db.add(a)
    db.flush()
    audit(
        db,
        user,
        ws.id,
        "media.upload",
        "media_asset",
        a.id,
        {"mime": mime, "bytes": total, **saved},
    )
    db.commit()
    return a


def delete_asset(db: Session, user: User, ws: Workspace, a: MediaAsset) -> None:
    live = db.scalars(
        select(PostVariant.status)
        .join(VariantMedia, VariantMedia.post_variant_id == PostVariant.id)
        .where(VariantMedia.media_id == a.id)
    ).all()
    if any(s in ("scheduled", "publishing") for s in live):
        raise MediaError("This file is attached to a scheduled post. Cancel it first.")
    if any(s == "published" for s in live):
        raise MediaError("This file was used in a published post and is kept for the record.")
    for link in db.scalars(select(VariantMedia).where(VariantMedia.media_id == a.id)):
        db.delete(link)
    path_of(a).unlink(missing_ok=True)
    audit(db, user, ws.id, "media.delete", "media_asset", a.id)
    db.delete(a)
    db.commit()


def media_problems(platform: str, assets: list[MediaAsset], required: bool) -> list[str]:
    """Blocking problems for publishing this media to this platform with today's adapters."""
    p: list[str] = []
    if required and not assets:
        p.append("Instagram posts need an image before publishing.")
    if len(assets) > 1:
        p.append("Only one image per post is supported so far; remove the extras.")
    for a in assets[:1]:
        video = a.mime_type.startswith("video/")
        if video:
            p.append("Video publishing is not supported yet. Use an image or publish manually.")
            continue
        if platform == "x":
            p.append("Image upload to X is not supported yet. Remove the image or post manually.")
        if platform == "instagram":
            if a.mime_type != "image/jpeg":
                p.append("Instagram's API accepts JPEG images only. Convert this file to JPEG.")
            if a.width and a.height:
                ratio = a.width / a.height
                if not 0.8 <= ratio <= 1.91:
                    p.append("Instagram needs an aspect ratio between 4:5 and 1.91:1.")
                if a.width < 320:
                    p.append("Instagram needs images at least 320 px wide.")
            if not get_settings().public_media_base_url:
                p.append(
                    "Instagram fetches media from a public URL. Set PUBLIC_MEDIA_BASE_URL "
                    "to your publicly reachable backend address."
                )
    return p
