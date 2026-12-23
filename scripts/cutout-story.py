"""Story layers from our own art in assets-src/ into web-src/assets/story/ (Fix 1).
hands.jpg: green key (also between the fingers), cropped to the crowd, desktop + phone sizes.
ballot-box.jpg: the sheet in the slot is cut out as its own layer; under it the box is rebuilt by copying pixels along the
  slot rail's direction (the rail, the lid and the dark opening all run that way), so the sheet can drop in for real.
ballots/b01..b11.webp: packed into one atlas (one request) at <= 200 px, plus atlas.json with the frames.
Run: python scripts/cutout-story.py   (prints the constants story.js uses)"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cutout import key_green, rgba  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "assets-src", ROOT / "web-src" / "assets" / "story"


def save(im, name, width, q=80):
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(OUT / f"{name}.webp", quality=q, method=6)
    print(name, im.size, (OUT / f"{name}.webp").stat().st_size // 1024, "KB")
    return im


def do_hands():
    c = np.asarray(Image.open(SRC / "hands.jpg").convert("RGB")).astype(np.float32)
    f, a = key_green(c)
    a[a < .05] = 0
    im = rgba(f, a)
    top = int(np.argmax((a > .5).mean(axis=1) > .01))  # first row with real content; stray pixels at the edge do not count
    im = im.crop((0, max(0, top - 6), im.width, im.height))
    print("hands crop", im.size)
    save(im, "hands", 1600, 78)
    save(im, "hands-m", 760, 78)


# ballot box, in source pixels (2304x1728)
SHEET = [(1150, 205), (1265, 255), (1404, 306), (1292, 560), (1080, 626), (986, 597)]
LIP = ((1077, 621), -0.19)          # front lip of the slot opening: point and slope (y = y0 + k (x - x0))
RAIL = np.array([1.0, -0.19])       # direction of the slot rail on screen


def do_box():
    c = np.asarray(Image.open(SRC / "ballot-box.jpg").convert("RGB")).astype(np.float32)
    H, W = c.shape[:2]
    poly = Image.new("L", (W, H), 0)
    ImageDraw.Draw(poly).polygon(SHEET, fill=255)
    region = np.asarray(poly.filter(ImageFilter.MaxFilter(9))) > 0
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    lum = c.mean(-1)
    # the sheet: pale cream and its dark ink outline, inside the region
    cream = (lum > 150) & (r - b < 95) & ~(g > r + 30)
    cm = Image.fromarray((cream & region).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(3))
    sheet = (np.asarray(cm) > 0) & region
    # sheet layer: keyed against the green where it meets the sky, cut against the box elsewhere
    f, a = key_green(c)
    sa = np.where(sheet, a, 0).astype(np.float32)
    sa = np.asarray(Image.fromarray((sa * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8))).astype(np.float32) / 255
    sh = rgba(f, sa)
    sb = sh.getchannel("A").getbbox()
    sh = sh.crop(sb)
    # box layer: fill the sheet's pixels by walking along the rail direction to the nearest pixel outside the sheet
    fill = c.copy()
    hole = np.asarray(Image.fromarray(sheet.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(15))) > 0  # with its ink outline
    ys, xs = np.nonzero(hole)
    out = np.zeros((len(ys), 3), np.float32)
    best = np.full(len(ys), 1e9)
    for sgn in (1, -1):
        found = np.zeros(len(ys), bool)
        for k in range(1, 700):
            px = np.clip(np.round(xs + sgn * RAIL[0] * k).astype(int), 0, W - 1)
            py = np.clip(np.round(ys + sgn * RAIL[1] * k).astype(int), 0, H - 1)
            ok = ~hole[py, px] & ~found & (k < best)
            out[ok] = c[py[ok], px[ok]]; best[ok] = k; found |= ok
            if found.all():
                break
    fill[ys, xs] = out
    sheet_fill = hole
    fill_img = Image.fromarray(fill.clip(0, 255).astype(np.uint8))
    # soften the copied streaks a little inside the sheet area only
    soft = np.asarray(fill_img.filter(ImageFilter.GaussianBlur(2.2))).astype(np.float32)
    w = np.asarray(Image.fromarray(sheet_fill.astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)[..., None] / 255
    fill = fill * (1 - w * .6) + soft * (w * .6)
    f2, a2 = key_green(fill)
    a2[a2 < .05] = 0
    box = rgba(f2, a2)
    bb = box.getchannel("A").point(lambda v: 255 * (v > 40)).getbbox()
    bb = (bb[0] - 4, min(bb[1], sb[1]) - 4, bb[2] + 4, bb[3] + 4)
    box = box.crop(bb)
    full = rgba(f, np.maximum(a2 * 0, a)).crop(bb)  # the untouched picture, for phones
    bw = 1100
    s = bw / box.width
    save(box, "box", bw, 80)
    save(full, "box-m", 640, 78)
    sw = round(sh.width * s)
    save(sh, "sheet", sw, 82)
    (x0, y0), k = LIP
    meta = {"box": [bw, round(box.height * s)], "sheet": [round((sb[0] - bb[0]) * s, 1), round((sb[1] - bb[1]) * s, 1), sw],
            "lip": [round((x0 - bb[0]) * s, 1), round((y0 - bb[1]) * s, 1), k],
            "drop": [round(-162 / 413, 3), round(380 / 413, 3)], "sheetLen": round(413 * s, 1)}
    print("BOX", json.dumps(meta))
    # debug overlay for checking by eye
    dbg = Image.fromarray(fill.clip(0, 255).astype(np.uint8)).crop((800, 150, 1500, 750))
    dbg.save(ROOT / "work" / "fix1" / "box-filled.png")


def do_atlas():
    files = sorted((SRC / "ballots").glob("b*.webp"))
    ims = []
    for p in files:
        im = Image.open(p).convert("RGBA")
        s = 200 / max(im.size)
        ims.append(im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS))
    pad, x, frames = 4, 0, []
    for im in ims:
        frames.append([x + pad, pad, im.width, im.height]); x += im.width + pad * 2
    at = Image.new("RGBA", (x, 200 + pad * 2), (0, 0, 0, 0))
    for im, fr in zip(ims, frames):
        at.paste(im, (fr[0], fr[1]))
    at.save(OUT / "ballots.webp", quality=84, method=6)
    print("atlas", at.size, (OUT / "ballots.webp").stat().st_size // 1024, "KB")
    print("FRAMES", json.dumps(frames))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    do_hands(); do_box(); do_atlas()
