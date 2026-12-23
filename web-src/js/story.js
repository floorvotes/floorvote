// Scroll story on a 2D canvas, drawn only when the scroll position changes (no ambient loop). Desktop only.
// The text sits in a fixed left column (DOM); this canvas draws the picture only to the right of it, never under it.
// 01 hands rise from the hall holding ballots, a few lift off   02 the ballot box: a sheet drops through the slot,
// three bad ballots bounce off   03 ballots fly up and set as gold beads at the closing block   04 the minutes print and
// the seal stamps the lower corner. All numbers are the DEMO cycle's (data/demo minutes), labelled demo.
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => 1 - Math.pow(1 - clamp(t), 3);
const inout = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const lerp = (a, b, t) => a + (b - a) * t;

// ballots atlas (scripts/cutout-story.py): [x, y, w, h]
const FR = [[4, 4, 200, 156], [212, 4, 200, 173], [420, 4, 200, 138], [628, 4, 194, 200], [830, 4, 149, 200], [987, 4, 200, 174], [1195, 4, 200, 152], [1403, 4, 200, 149], [1611, 4, 200, 151], [1819, 4, 200, 100], [2027, 4, 200, 138]];
// ballot box layers, in box.webp pixels
const BOX = { w: 1100, h: 1048, sx: 422.7, sy: 3.1, sw: 316, sh: 325, lipX: 490.6, lipY: 320.9, lipK: -0.19, dx: -0.392, dy: 0.92, len: 318.6 };
// the demo minutes (same numbers as /minutes/demo-cycle)
const M = { title: "DEMO: publish every holder question asked at the annual meeting", block: "110", for: 2100, against: 2625, abstain: 4200, turnout: "14.52%", result: "not carried", ballots: 4, counted: 3, root: "0x381f0f4a...2ed445710",
  // the four demo ballots of /api/minutes/demo-cycle: wallet, choice, weight (shares-equivalent), counted
  list: [["0x3C44...93BC", "against", "2,625", 1], ["0x7099...79C8", "abstain", "4,200", 1], ["0x90F7...b906", "for", "0", 0], ["0x9965...A4dc", "for", "2,100", 1]] };

export function createStory(canvas, column) {
  const ctx = canvas.getContext("2d");
  const imgs = {}, sprites = [];
  let W = 0, H = 0, X0 = 0, dpr = 1, p = 0, ready = false;
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);

  // 14 ballots that lift off the raised hands in 01, 90 that fly up and become beads in 03
  const lift = Array.from({ length: 14 }, (_, i) => ({ f: i % 11, fx: 0.08 + rnd() * 0.84, z: rnd(), d: rnd() * 0.35, rot: (rnd() - 0.5) * 1.2, spin: (rnd() - 0.5) * 5, ph: rnd() * 6, drift: (rnd() - 0.5) * 0.25 }));
  const N = 90;
  const flock = Array.from({ length: N }, (_, i) => {
    const a = i * 2.39996, r = Math.sqrt(i + 0.6) / Math.sqrt(N);
    return { f: (i * 7) % 11, a, r, fx: rnd(), z: rnd(), d: rnd(), rot: (rnd() - 0.5) * 1.6, spin: (rnd() - 0.5) * 6, ph: rnd() * 6 };
  }).sort((a, b) => a.z - b.z);
  const refused = [{ x: -0.16, d: 0, out: -1 }, { x: 0.04, d: 0.09, out: 1 }, { x: 0.2, d: 0.18, out: 1 }];

  const load = (k, src) => new Promise((res) => { const im = new Image(); im.onload = () => { imgs[k] = im; res(); }; im.onerror = res; im.src = src; });
  const fonts = document.fonts ? Promise.all(['400 30px "Serif"', '400 16px "Sans"', '600 16px "Sans"', '400 14px "Mono"'].map((f) => document.fonts.load(f))).catch(() => {}) : Promise.resolve();
  const ok = Promise.all([
    load("sky", "/assets/hero/sky-s.webp"), load("disc", "/assets/hero/disc-m.webp"), load("hands", "/assets/story/hands.webp"),
    load("box", "/assets/story/box.webp"), load("sheet", "/assets/story/sheet.webp"), load("atlas", "/assets/story/ballots.webp"), fonts,
  ]).then(() => { prerender(); ready = true; resize(); });

  // each ballot frame at three focus levels: 0 sharp, 1 far (soft), 2 near (very soft)
  function prerender() {
    // the crowd's left and right edges fade out instead of ending in a straight cut
    if (imgs.hands) {
      const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = imgs.hands.width; c.height = imgs.hands.height;
      g.drawImage(imgs.hands, 0, 0); g.globalCompositeOperation = "destination-in";
      const m = g.createLinearGradient(0, 0, c.width, 0); m.addColorStop(0, "rgba(0,0,0,0)"); m.addColorStop(0.12, "#000"); m.addColorStop(0.88, "#000"); m.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = m; g.fillRect(0, 0, c.width, c.height); imgs.handsF = c;
    }
    if (!imgs.atlas) return;
    for (const [x, y, w, h] of FR) {
      const lv = [0, 2.2, 5].map((b) => {
        const c = document.createElement("canvas"), m = 12; c.width = w + m * 2; c.height = h + m * 2;
        const g = c.getContext("2d"); if (b) g.filter = `blur(${b}px)`; g.drawImage(imgs.atlas, x, y, w, h, m, m, w, h); return c;
      });
      sprites.push(lv);
    }
  }
  function sprite(f, z, x, y, size, rot, flip, alpha) {
    const lv = z < 0.3 ? 1 : z > 0.9 ? 2 : 0, c = sprites[f][lv], [, , w, h] = FR[f], k = size / Math.max(w, h);
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(flip, 1); ctx.globalAlpha = alpha;
    ctx.drawImage(c, -c.width / 2 * k, -c.height / 2 * k, c.width * k, c.height * k); ctx.restore();
  }
  const depthSize = (z) => (z > 0.9 ? lerp(120, 170, (z - 0.9) * 10) : lerp(24, 74, Math.pow(z / 0.9, 1.4)));

  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const c = column.getBoundingClientRect(), me = canvas.getBoundingClientRect();
    X0 = Math.round(c.right - me.left + 48);
    draw();
  }
  function cover(im, alpha) {
    const sc = Math.max(W / im.width, H / im.height);
    ctx.globalAlpha = alpha; ctx.drawImage(im, (W - im.width * sc) / 2, (H - im.height * sc) / 2, im.width * sc, im.height * sc); ctx.globalAlpha = 1;
  }
  const text = (t, x, y, font, col, align = "left") => { ctx.font = font; ctx.fillStyle = col; ctx.textAlign = align; ctx.fillText(t, x, y); };
  function wrap(t, x, y, maxW, lh, font, col) {
    ctx.font = font; const words = t.split(" "); let line = "", n = 0;
    for (const w of words) { const tt = line ? line + " " + w : w; if (ctx.measureText(tt).width > maxW && line) { text(line, x, y + n * lh, font, col); line = w; n++; } else line = tt; }
    text(line, x, y + n * lh, font, col); return n + 1;
  }

  function draw() {
    if (!ready || !W) return;
    const S = p * 4, RW = W - X0 - 32, cx = X0 + RW / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalAlpha = 1;
    ctx.fillStyle = "#0b1430"; ctx.fillRect(0, 0, W, H);
    // the sky stays dim behind the words; it comes up a little only while the beads set (03)
    cover(imgs.sky, 0.12 + 0.12 * ease((S - 2.45) / 0.35) * (1 - ease((S - 3) / 0.3)));
    // the text column side stays darker than the picture side at every step
    { const d = ctx.createLinearGradient(0, 0, X0, 0); d.addColorStop(0, "rgba(11,20,48,.6)"); d.addColorStop(1, "rgba(11,20,48,.5)"); ctx.fillStyle = d; ctx.fillRect(0, 0, X0, H); }
    ctx.save(); ctx.beginPath(); ctx.rect(X0, 0, W - X0, H); ctx.clip();

    // 01: the hall raises its hands
    const handsIn = ease(S / 0.6), handsOut = ease((S - 0.88) / 0.3);
    if (imgs.hands && handsOut < 1) {
      // full height, centre-cropped to the picture side; the cut sides fade into the night
      const im = imgs.handsF || imgs.hands, ar = im.width / im.height, hh = Math.min(H * 0.48, (RW - 40) / ar * 1.7), fullW = hh * ar;
      const hw = Math.min(fullW, RW - 40), srcW = im.width * hw / fullW, srcX = (im.width - srcW) / 2;
      const hx = X0 + 40 + (RW - 40 - hw) / 2, hy = H - hh * handsIn + hh * 0.9 * handsOut + 10;
      ctx.globalAlpha = 1 - handsOut * 0.6; ctx.drawImage(im, srcX, 0, srcW, im.height, hx, hy, hw, hh);
      if (hw < fullW) for (const [x0, x1] of [[hx, hx + 90], [hx + hw, hx + hw - 90]]) {
        const e = ctx.createLinearGradient(x0, 0, x1, 0); e.addColorStop(0, "rgba(11,20,48,1)"); e.addColorStop(1, "rgba(11,20,48,0)");
        ctx.fillStyle = e; ctx.fillRect(Math.min(x0, x1), hy - 2, 90, hh + 4);
      }
      ctx.globalAlpha = 1;
    }
    // ... and a few ballots lift off and float up past the top
    for (const b of lift) {
      const t = (S - 0.35 - b.d) / 1.15; if (t <= 0 || t >= 1) continue;
      const x = X0 + RW * b.fx + Math.sin(t * 5 + b.ph) * 18 + b.drift * RW * t, y = H * 0.78 - t * (H * 0.95);
      sprite(b.f, b.z, x, y, depthSize(b.z), b.rot + b.spin * t * 0.4, 0.4 + 0.6 * Math.abs(Math.cos(t * 3 + b.ph)), clamp(t * 6) * (b.z > 0.9 ? 0.8 : 1));
    }

    // 02: the ballot box; the sheet drops through the slot, three bad ballots bounce off it
    const boxIn = ease((S - 1.1) / 0.3), boxOut = ease((S - 2.04) / 0.28);
    if (imgs.box && boxIn > 0 && boxOut < 1) {
      const bw = Math.min(RW * 0.62, H * 0.62), k = bw / BOX.w, bh = BOX.h * k, bx = cx - bw / 2, by = H * 0.5 - bh * 0.42 + (1 - boxIn) * H * 0.35 + boxOut * H * 0.12;
      ctx.globalAlpha = boxIn * (1 - boxOut);
      ctx.drawImage(imgs.box, bx, by, bw, bh);
      // the sheet slides along its own long axis; everything below the slot's front lip is hidden inside the box
      const o = lerp(-0.12, 1.08, inout((S - 1.28) / 0.4)) * BOX.len;
      ctx.save(); ctx.translate(bx, by); ctx.scale(k, k);
      ctx.beginPath(); ctx.moveTo(-200, BOX.lipY + BOX.lipK * (-200 - BOX.lipX)); ctx.lineTo(BOX.w + 200, BOX.lipY + BOX.lipK * (BOX.w + 200 - BOX.lipX)); ctx.lineTo(BOX.w + 200, -2000); ctx.lineTo(-200, -2000); ctx.closePath(); ctx.clip();
      if (imgs.sheet) ctx.drawImage(imgs.sheet, BOX.sx + BOX.dx * o, BOX.sy + BOX.dy * o, BOX.sw, BOX.sh);
      ctx.restore();
      // three refused: they fall to the slot and bounce away with a gold cross
      const slotX = bx + (BOX.sx + BOX.sw * 0.45) * k, slotY = by + (BOX.lipY - 8) * k;
      refused.forEach((r, i) => {
        const t = (S - 1.52 - r.d) / 0.36; if (t <= 0) return;
        const fall = clamp(t / 0.45), out = clamp((t - 0.45) / 0.55);
        const x = slotX + r.x * bw + r.out * out * bw * 0.32, y = lerp(-60, slotY - 20, ease(fall)) - Math.sin(out * Math.PI) * bh * 0.22 + out * out * bh * 0.25;
        const a = (1 - clamp((t - 0.85) / 0.4)) * (1 - boxOut);
        sprite((i * 4 + 2) % 11, 0.5, x, y, 54, r.out * out * 2.2, 1, a);
        if (out > 0) { ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = "#d4a84b"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - 9, y - 9); ctx.lineTo(x + 9, y + 9); ctx.moveTo(x + 9, y - 9); ctx.lineTo(x - 9, y + 9); ctx.stroke(); ctx.restore(); }
      });
      const la = clamp((S - 1.66) / 0.1) * (1 - boxOut);
      if (la > 0) { ctx.globalAlpha = la; text("refused at the slot: no tokens / edited / replayed", cx, Math.min(by + bh + 34, H - 28), '500 15px "Mono", ui-monospace, monospace', "rgba(232,200,128,.95)", "center"); }
      ctx.globalAlpha = 1;
    }

    // 03: ballots fly up and set as gold beads in the mosaic at the closing block
    const cy = H * 0.45, R = Math.min(RW * 0.42, H * 0.36);
    const dimB = 1 - 0.65 * ease((S - 3.0) / 0.25);
    if (S > 2.0) for (const b of flock) {
      const t = inout((S - 2.0 - b.d * 0.3) / 0.5), m = ease((S - 2.5 - b.d * 0.12) / 0.22);
      if (t <= 0) continue;
      const tx = cx + Math.cos(b.a) * b.r * R, ty = cy + Math.sin(b.a) * b.r * R * 0.92;
      const x0 = X0 + RW * (0.1 + b.fx * 0.8), y0 = H * 0.92;
      const x = lerp(x0, tx, t) + Math.sin(t * Math.PI) * (b.fx - 0.5) * 80, y = lerp(y0, ty, t) - Math.sin(t * Math.PI) * H * 0.1;
      if (m < 1) {
        const size = lerp(depthSize(b.z), 16, t * t), z = lerp(b.z, 0.5, t);
        sprite(b.f, z, x, y, size, b.rot * (1 - t) + b.spin * (1 - t) * 0.6, 0.35 + 0.65 * Math.abs(Math.cos((1 - t) * 4 + b.ph)), (1 - m) * dimB);
      }
      if (m > 0) {
        ctx.save(); ctx.translate(x, y); ctx.globalAlpha = m * dimB;
        const g = ctx.createRadialGradient(-1.6, -1.6, 0, 0, 0, 6.5);
        g.addColorStop(0, "#fff6d8"); g.addColorStop(0.4, "#d4a84b"); g.addColorStop(1, "#7a5512");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 6.2, 0, 6.29); ctx.fill(); ctx.restore();
      }
    }
    const ringA = ease((S - 2.7) / 0.15) * (1 - ease((S - 3.0) / 0.2));
    if (ringA > 0) {
      ctx.globalAlpha = ringA; ctx.strokeStyle = "rgba(255,255,255,.45)"; ctx.setLineDash([4, 6]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 1.1, R * 1.02, 0, 0, 6.29); ctx.stroke(); ctx.setLineDash([]);
      text("counted at closing block 110 (demo)", cx, Math.min(cy + R * 1.02 + 34, H - 24), '500 15px "Mono", ui-monospace, monospace', "rgba(255,255,255,.9)", "center");
      ctx.globalAlpha = 1;
    }

    // 04: the minutes print, then the seal stamps the lower right corner
    if (S > 2.95) minutes(S, cx, RW);
    ctx.restore();
    // a soft edge so nothing in the picture ends in a hard line next to the text column
    const g = ctx.createLinearGradient(X0, 0, X0 + 90, 0); g.addColorStop(0, "rgba(11,20,48,.5)"); g.addColorStop(1, "rgba(11,20,48,0)");
    ctx.fillStyle = g; ctx.fillRect(X0, 0, 90, H);
  }

  function minutes(S, cx, RW) {
    const L0 = X0 + 72, sh = Math.min(H * 0.9, (W - 32 - L0) * 1.25), sw = Math.min(sh / 1.32, W - 32 - L0), sx = Math.max(L0, cx - sw / 2);
    const up = ease((S - 3.0) / 0.22), sy = (H - sh) / 2 + (1 - up) * 60;
    const P = Math.round(clamp(sw * 0.07, 24, 40)), IW = sw - P * 2, full = sh >= 600 && IW >= 330;
    const fs = clamp(sw / 32, 14, 16), mono = '400 14px "Mono", ui-monospace, monospace', monoB = '500 15px "Mono", ui-monospace, monospace';
    const sans = (w, z = fs) => `${w} ${z}px "Sans", system-ui, sans-serif`;
    const row = (k) => clamp((S - 3.1 - k * 0.028) / 0.06); // rows print in one by one
    ctx.save(); ctx.globalAlpha = up;
    ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18; ctx.fillStyle = "#fbfaf6"; ctx.fillRect(sx, sy, sw, sh); ctx.restore();
    ctx.save(); ctx.globalAlpha = up * 0.5; ctx.strokeStyle = "rgba(14,20,36,.25)"; ctx.strokeRect(sx + 8.5, sy + 8.5, sw - 17, sh - 17); ctx.restore();
    if (up < 0.5) return;
    const ink = "#0e1424", ink2 = "rgba(14,20,36,.74)", ink3 = "rgba(14,20,36,.6)", line = "rgba(14,20,36,.22)";
    const hr = (y, a, w = 1) => { ctx.globalAlpha = a; ctx.fillStyle = line; ctx.fillRect(sx + P, y, IW, w); };
    let y = sy + P + 12;
    // head
    ctx.globalAlpha = row(0); text("FLOORVOTE / HOLDER MEETING", sx + P, y, mono, ink2);
    const dw = 64; ctx.strokeStyle = "#866212"; ctx.lineWidth = 1.5; ctx.strokeRect(sx + sw - P - dw, y - 16, dw, 23); text("DEMO", sx + sw - P - dw / 2, y + 1, '600 14px "Mono", ui-monospace, monospace', "#866212", "center");
    y += 14; hr(y, row(0), 2);
    const ts = Math.round(clamp(sw * 0.105, 36, 58)); y += ts + 8;
    ctx.globalAlpha = row(1); text("Minutes", sx + P, y, `400 ${ts}px "Serif", Georgia, serif`, ink);
    text("of the holder meeting", sx + sw - P, y, sans(400, 14), ink3, "right");
    y += fs * 1.8;
    ctx.globalAlpha = row(2); const n = wrap(M.title, sx + P, y, IW, fs * 1.38, sans(500), ink);
    y += (n - 1) * fs * 1.38 + fs * 1.5;
    ctx.globalAlpha = row(3); text(`motion demo-cycle / closing block ${M.block}`, sx + P, y, mono, ink2);
    y += 16; hr(y, row(3)); y += 34;
    // result bars, shares-equivalent and share of votes cast
    const tot = M.for + M.against + M.abstain, lw = 84, vw = 132, bw = IW - lw - vw - 14;
    [["For", M.for, "#0e1424"], ["Against", M.against, "#5b6478"], ["Abstain", M.abstain, "#a9afbc"]].forEach(([l, v, col], i) => {
      ctx.globalAlpha = row(4 + i);
      text(l, sx + P, y, sans(600), ink);
      ctx.fillStyle = "rgba(14,20,36,.08)"; ctx.fillRect(sx + P + lw, y - 13, bw, 14);
      ctx.fillStyle = col; ctx.fillRect(sx + P + lw, y - 13, bw * (v / tot) * ease((S - 3.14 - i * 0.03) / 0.16), 14);
      text(v.toLocaleString("en-US"), sx + sw - P - 62, y, monoB, ink, "right");
      text(`${(100 * v / tot).toFixed(1)}%`, sx + sw - P, y, monoB, ink, "right");
      y += fs * 2.1;
    });
    // turnout as its own figure
    ctx.globalAlpha = row(7); text("Turnout", sx + P, y, sans(600), ink);
    text(`${M.turnout} of token supply`, sx + P + lw, y, sans(400), ink2);
    text(`Not carried`, sx + sw - P, y, sans(600), "#866212", "right");
    y += 18; hr(y, row(7)); y += 30;
    // the ballots, as printed in the minutes
    
    if (full) {
      ctx.globalAlpha = row(8); text("BALLOTS", sx + P, y, mono, ink3); text("WEIGHT AT BLOCK 110", sx + sw - P, y, mono, ink3, "right"); y += 24;
      M.list.forEach(([w, c, wt, ok], i) => {
        ctx.globalAlpha = row(9 + i);
        text(w, sx + P, y, mono, ok ? ink : ink3); text(c, sx + P + IW * 0.42, y, mono, ok ? ink : ink3);
        text(ok ? wt : "not counted", sx + sw - P, y, mono, ok ? ink : "#866212", "right"); y += 22;
      });
      y += 4; hr(y, row(12)); y += 28;
    }
    // closing record: kept to the left of the seal's corner
    const kx = sx + P + 124;
    const kv = [["closing block", `${M.block} (demo)`], ["ballots", `${M.ballots} signed / ${M.counted} counted`], ["root", M.root], ["counter", "signed"]];
    kv.forEach(([k, v], i) => {
      ctx.globalAlpha = row(13 + i); text(k, sx + P, y, mono, ink3);
      const colW = sx + sw - P - kx; ctx.font = mono; let vv = v; while (ctx.measureText(vv).width > colW && vv.length > 8) vv = vv.slice(0, -2);
      text(vv, kx, y, mono, ink); y += 22;
    });
    ctx.globalAlpha = row(17); ctx.font = mono;
    // the seal sits in the lower right corner below every line of text; the re-run line goes beside it when there is room
    const rr = "Re-run it: /verify?id=demo-cycle", rw = ctx.measureText(rr).width, bot = sy + sh - P;
    let D = Math.min(sw * 0.27, sh * 0.2, bot - (y + 2));
    const beside = sx + P + rw + 18 < sx + sw - P - D;
    if (!beside) D = Math.min(D, bot - (y + 30));
    D = Math.round(Math.max(64, D)); const sealX = sx + sw - P - D, sealY = bot - D;
    text(rr, sx + P, beside ? bot : y + 10, mono, ink2);
    // the seal: slides in from the right at its own height (never across the text), stamps the corner, lifts away to the right
    const down = ease((S - 3.5) / 0.18), lift = ease((S - 3.76) / 0.18);
    if (down > 0.98) {
      ctx.save(); ctx.globalAlpha = clamp((S - 3.66) / 0.05) * 0.55; ctx.globalCompositeOperation = "multiply";
      ctx.translate(sealX + D / 2, sealY + D / 2); ctx.rotate(-0.2); ctx.drawImage(imgs.disc, -D / 2, -D / 2, D, D); ctx.restore();
    }
    if (down > 0 && lift < 1) {
      const dx = (1 - down) * (D * 1.2 + P + 60) + lift * (D * 1.2 + P + 60), dy = -(1 - down) * D * 0.35 - lift * D * 0.35, sc = 1 + (1 - down) * 0.3 + lift * 0.2;
      ctx.save(); ctx.globalAlpha = 1 - lift; ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 14 + (1 - down) * 24;
      ctx.translate(sealX + D / 2 + dx, sealY + D / 2 + dy); ctx.rotate(-0.2 + (1 - down) * 0.8); ctx.drawImage(imgs.disc, -D / 2 * sc, -D / 2 * sc, D * sc, D * sc); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  addEventListener("resize", () => ready && resize());
  return { ok, setProgress(v) { if (Math.abs(v - p) < 0.0005) return; p = v; draw(); }, redraw: draw };
}
