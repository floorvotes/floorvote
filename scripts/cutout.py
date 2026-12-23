"""Cuts our own layers in assets-src/ into web layers in web-src/assets/hero/.
herald.jpg: green key + spill removal, then split into body and cloak-tips (the tips drift on their own).
disc.jpg: cut by a fitted circle, not by colour (its background is a paler green close to the gold's shadows).
sky.jpg: graded toward navy/teal/gold, a darker field top right behind the white H1, plus a phone crop.
Run: python -I scripts/cutout.py"""
import numpy as np
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "assets-src", ROOT / "web-src" / "assets" / "hero"


def border_bg(c):
    ring = np.concatenate([c[:24].reshape(-1, 3), c[-24:].reshape(-1, 3), c[:, :24].reshape(-1, 3), c[:, -24:].reshape(-1, 3)])
    return np.median(ring, axis=0)


def key_green(c, lo=.12, hi=.85):
    """Unmix a green background per pixel (local bg varies, so use the brightest green measure seen)."""
    bg = border_bg(c)
    m = lambda a: a[..., 1] - np.maximum(a[..., 0], a[..., 2])
    k = m(c) / m(bg[None])[0]
    a = 1 - np.clip((k - lo) / (hi - lo), 0, 1)
    f = np.clip((c - (1 - a[..., None]) * bg) / np.maximum(a[..., None], .05), 0, 255)
    spill = np.maximum(m(f), 0)
    f[..., 1] -= spill
    return f, a


def save(im, name, width, q=82):
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(OUT / f"{name}.webp", quality=q, method=6)
    print(name, im.size, (OUT / f"{name}.webp").stat().st_size // 1024, "KB")
    return im


def rgba(f, a):
    return Image.fromarray(np.dstack([f, a * 255]).clip(0, 255).astype(np.uint8), "RGBA")


def poly_mask(size, poly, blur):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).polygon(poly, fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(blur))).astype(np.float32) / 255


def do_herald():
    c = np.asarray(Image.open(SRC / "herald.jpg").convert("RGB")).astype(np.float32)
    f, a = key_green(c)
    a[a < .04] = 0
    W, H = c.shape[1], c.shape[0]
    im = rgba(f, a)
    bbox = im.getchannel("A").point(lambda v: 255 * (v > 40)).getbbox()
    print("herald bbox", bbox, "of", (W, H))
    # cloak tips: the torn right/lower part of the cloak (points in fractions of the 3200x2411 source)
    tips = [(.79, .52), (1, .40), (1, 1), (.66, 1), (.64, .92), (.70, .78), (.75, .66)]
    m = poly_mask((W, H), [(x * W, y * H) for x, y in tips], 18)
    A = np.asarray(im).astype(np.float32)
    tip = A.copy(); tip[..., 3] *= m
    # The body stays fully opaque wherever the tips' soft edge ramps, and is cut only where the tips are already solid.
    # (A soft cut on both layers made a pale see-through seam across the cloak and tunic.)
    inner = np.clip((m - .985) / .015, 0, 1)
    body2 = A.copy(); body2[..., 3] *= (1 - inner)
    for arr, n in ((A, "herald"), (body2, "herald-body"), (tip, "herald-tips")):
        img = Image.fromarray(arr.clip(0, 255).astype(np.uint8), "RGBA").crop(bbox)
        save(img, n, 1400, 80)
        if n == "herald": save(img, n + "-m", 760, 80)


def do_disc():
    c = np.asarray(Image.open(SRC / "disc.jpg").convert("RGB")).astype(np.float32)
    bg = np.array([108, 191, 93], np.float32)
    d = np.sqrt(((c - bg) ** 2).sum(-1))
    fg = d > 60
    ys, xs = np.nonzero(fg)
    # robust circle: centre = mean of the solid mask, radius from its area
    cx, cy = xs.mean(), ys.mean(); r = np.sqrt(fg.sum() / np.pi)
    print("disc circle", round(cx), round(cy), round(r))
    r -= 6  # cut just inside the rim so no green halo survives
    Y, X = np.mgrid[:c.shape[0], :c.shape[1]]
    dist = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2)
    a = np.clip((r - dist) / 2.5, 0, 1)
    # remove green spill on the rim
    spill = np.maximum(c[..., 1] - np.maximum(c[..., 0], c[..., 2]) * .98, 0)
    c[..., 1] -= spill * (dist > r - 40)
    im = rgba(c, a).crop((int(cx - r - 2), int(cy - r - 2), int(cx + r + 2), int(cy + r + 2)))
    save(im, "disc", 960, 76); save(im, "disc-m", 560, 80)


def do_sky():
    s = np.asarray(Image.open(SRC / "sky.jpg").convert("RGB")).astype(np.float32) / 255
    H, W = s.shape[:2]
    Y, X = np.mgrid[:H, :W]; x, y = X / W, Y / H
    # darker field behind the white H1 (top right) and behind the corner labels (top left)
    dark = .62 * np.exp(-(((x - .80) / .26) ** 2 + ((y - .16) / .22) ** 2))
    dark += .45 * np.exp(-(((x - .03) / .10) ** 2 + ((y - .15) / .30) ** 2))
    s = s * (1 - np.clip(dark, 0, .7))[..., None]
    # pull the blacks toward navy #0b1430
    navy = np.array([11, 20, 48]) / 255
    lum = s.mean(-1, keepdims=True)
    s = s + navy * np.clip(.22 - lum, 0, .22) / .22 * .8
    im = Image.fromarray((s.clip(0, 1) * 255).astype(np.uint8))
    save(im, "sky", 2000, 68)
    save(im.crop((int(W * .02), 0, int(W * .62), H)), "sky-m", 900, 74)
    # small copy for the story canvas and the bead field
    save(im, "sky-s", 1200, 72)
    # footer band: a thin strip of the same mosaic, the wordmark sits on its lower edge
    save(im.crop((0, int(H * .30), W, int(H * .62))), "sky-band", 1600, 60)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    do_herald(); do_disc(); do_sky()
