"""Shrink uploaded images before they are stored.

Rules, in order of importance:
- Never make a file worse: the compressed result is used only if it is smaller; otherwise the
  original bytes stay.
- Output stays JPEG or PNG, the two formats every connected platform accepts. WebP is converted.
- Transparency is kept (PNG). Opaque photos become JPEG; opaque PNG graphics and screenshots stay
  PNG unless JPEG is much smaller, because JPEG blurs sharp text and edges.
- Longest side is capped at 2048 px, which is above what Facebook, Instagram, LinkedIn and X show.
- Metadata (GPS position, camera, software) is dropped; the orientation is applied to the pixels.
- Animated files (GIF, animated WebP) and video are left untouched. Video needs ffmpeg, which
  this installation does not have, so videos are stored as uploaded.
"""

import io
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageCms, ImageOps

MAX_SIDE = 2048
JPEG_QUALITY = 80
PIXEL_LIMIT = 60_000_000  # refuse to decode decompression bombs
JPEG_WINS_BELOW = 0.6  # opaque PNG becomes JPEG only if it is under this share of the PNG size


@dataclass
class Compressed:
    changed: bool
    original_bytes: int
    new_bytes: int
    mime: str | None = None


def _has_alpha(im: Image.Image) -> bool:
    if im.mode in ("RGBA", "LA"):
        return im.getchannel("A").getextrema()[0] < 255
    return "transparency" in im.info


def _to_srgb(im: Image.Image) -> Image.Image:
    icc = im.info.get("icc_profile")
    if not icc:
        return im
    try:
        src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
        out = ImageCms.profileToProfile(im, src, ImageCms.createProfile("sRGB"), outputMode=im.mode)
        return out or im
    except (ImageCms.PyCMSError, OSError, ValueError):
        return im


def _encode(im: Image.Image, fmt: str) -> bytes:
    buf = io.BytesIO()
    if fmt == "JPEG":
        im.convert("RGB").save(
            buf, "JPEG", quality=JPEG_QUALITY, optimize=True, progressive=True, exif=b""
        )
    else:
        im.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def compress_image(path: Path) -> Compressed:
    """Rewrite the file at `path` in place when that makes it smaller. Never raises."""
    original = path.stat().st_size
    keep = Compressed(False, original, original)
    try:
        Image.MAX_IMAGE_PIXELS = PIXEL_LIMIT
        with Image.open(path) as im:
            src_fmt = im.format
            if src_fmt not in ("JPEG", "PNG", "WEBP") or getattr(im, "n_frames", 1) > 1:
                return keep
            im.load()
            im = ImageOps.exif_transpose(im)
            im = _to_srgb(im)
            if max(im.size) > MAX_SIDE:
                im.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            if _has_alpha(im):
                data, mime = _encode(im.convert("RGBA"), "PNG"), "image/png"
            elif src_fmt == "JPEG":
                data, mime = _encode(im, "JPEG"), "image/jpeg"
            else:
                png = _encode(im.convert("RGB"), "PNG")
                jpg = _encode(im, "JPEG")
                if len(jpg) < len(png) * JPEG_WINS_BELOW:
                    data, mime = jpg, "image/jpeg"
                else:
                    data, mime = png, "image/png"
    except (OSError, ValueError, Image.DecompressionBombError, Image.UnidentifiedImageError):
        return keep
    # WebP is stored as JPEG or PNG even when not smaller, so every platform can use it.
    if len(data) >= original and src_fmt != "WEBP":
        return keep
    path.write_bytes(data)
    return Compressed(True, original, len(data), mime)
