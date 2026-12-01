import io
import random

from PIL import Image

from app.services.compress import MAX_SIDE, compress_image


def _noise(size, mode="RGB"):
    rnd = random.Random(1)
    px = bytes(rnd.randrange(256) for _ in range(size[0] * size[1] * len(mode)))
    return Image.frombytes(mode, size, px)


def _save(tmp_path, im, fmt, name, **kw):
    p = tmp_path / name
    im.save(p, fmt, **kw)
    return p


def test_big_jpeg_is_resized_recompressed_and_loses_metadata(tmp_path):
    im = Image.new("RGB", (3600, 2400))
    im.paste(_noise((900, 600)).resize((3600, 2400)))
    exif = Image.Exif()
    exif[0x010F] = "SomeCamera"
    p = _save(tmp_path, im, "JPEG", "a.jpg", quality=98, exif=exif)
    before = p.stat().st_size
    c = compress_image(p)
    assert c.changed and p.stat().st_size < before / 2
    with Image.open(p) as out:
        assert out.format == "JPEG" and max(out.size) == MAX_SIDE
        assert not out.getexif()


def test_transparent_png_stays_png_with_transparency(tmp_path):
    im = _noise((600, 600), "RGBA")
    im.putalpha(Image.linear_gradient("L").resize((600, 600)))
    p = _save(tmp_path, im, "PNG", "a.png")
    compress_image(p)
    with Image.open(p) as out:
        assert out.format == "PNG" and out.mode == "RGBA"
        assert out.getchannel("A").getextrema()[0] < 255


def test_photo_like_png_becomes_jpeg_but_flat_graphics_stay_png(tmp_path):
    photo = _save(tmp_path, _noise((800, 800)).filter(__import__("PIL.ImageFilter").ImageFilter.GaussianBlur(3)), "PNG", "p.png")
    assert compress_image(photo).mime == "image/jpeg"
    flat = _save(tmp_path, Image.new("RGB", (800, 800), "#0b3d2e"), "PNG", "f.png", compress_level=0)
    c = compress_image(flat)
    assert c.mime in (None, "image/png")
    with Image.open(flat) as out:
        assert out.format == "PNG"


def test_webp_is_converted_and_gif_and_garbage_are_untouched(tmp_path):
    w = _save(tmp_path, _noise((500, 500)), "WEBP", "a.webp")
    assert compress_image(w).mime in ("image/jpeg", "image/png")
    with Image.open(w) as out:
        assert out.format in ("JPEG", "PNG")
    frames = [Image.new("RGB", (50, 50), c) for c in ("red", "blue")]
    g = tmp_path / "a.gif"
    frames[0].save(g, "GIF", save_all=True, append_images=frames[1:])
    raw = g.read_bytes()
    assert not compress_image(g).changed and g.read_bytes() == raw
    bad = tmp_path / "b.png"
    bad.write_bytes(b"not an image")
    assert not compress_image(bad).changed and bad.read_bytes() == b"not an image"


def test_already_small_file_is_never_made_bigger(tmp_path):
    p = _save(tmp_path, Image.new("RGB", (40, 40), "white"), "JPEG", "s.jpg", quality=20, optimize=True)
    raw = p.read_bytes()
    compress_image(p)
    assert p.read_bytes() == raw or p.stat().st_size < len(raw)


def test_upload_endpoint_stores_a_smaller_resized_file(client):
    from tests.test_publishing import upload, world

    hh, _ = world(client)
    im = Image.new("RGB", (3000, 2000))
    im.paste(_noise((750, 500)).resize((3000, 2000)))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=98)
    raw = buf.getvalue()
    r = upload(client, hh, raw, name="big.jpg")
    assert r.status_code == 201, r.text
    m = r.json()
    assert m["size_bytes"] < len(raw) / 2 and max(m["width"], m["height"]) == MAX_SIDE
    served = client.get(f"/api/media/{m['id']}/file")
    assert len(served.content) == m["size_bytes"]
