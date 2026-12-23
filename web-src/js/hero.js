// Hero layers. CSS turns the seal and drifts the cloak tips; this file adds pointer depth and bead glints on desktop.
// Glints: a 2D canvas over the mosaic, points found on the brightest beads of the sky image itself. 30 fps cap, DPR <= 1.5,
// stops off-screen, on a hidden tab and after 20 s without input. Phones and reduced motion get the still layers only.
const SKY_W = 2000, SKY_H = 1129, POS_Y = 0.42;

export function startHero(root) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(pointer:fine) and (min-width: 721px)").matches;
  let visible = true, pts = [], raf = 0, lastInput = performance.now();
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; root.classList.toggle("off", !visible); if (visible) wake(); }).observe(root);
  function wake() { lastInput = performance.now(); if (!raf && pts.length && visible) raf = requestAnimationFrame(frame); }
  if (reduced || !fine) return;

  // pointer depth: eased toward the target, written as two CSS variables
  let tx = 0, ty = 0, px = 0, py = 0, depthRaf = 0;
  const depth = () => {
    px += (tx - px) * 0.08; py += (ty - py) * 0.08;
    root.style.setProperty("--px", px.toFixed(3)); root.style.setProperty("--py", py.toFixed(3));
    depthRaf = Math.abs(tx - px) + Math.abs(ty - py) > 0.002 ? requestAnimationFrame(depth) : 0;
  };
  root.addEventListener("pointermove", (e) => { tx = (e.clientX / innerWidth - 0.5) * 2; ty = (e.clientY / innerHeight - 0.5) * 2; if (!depthRaf) depthRaf = requestAnimationFrame(depth); wake(); }, { passive: true });
  root.addEventListener("pointerleave", (e) => { if (e.pointerType !== "mouse") return; tx = ty = 0; if (!depthRaf) depthRaf = requestAnimationFrame(depth); });

  // glints
  const cv = root.querySelector("#glint"), ctx = cv.getContext("2d");
  let W = 0, H = 0, dpr = 1, last = 0;
  const size = () => {
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    W = cv.clientWidth; H = cv.clientHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  };
  const sprite = document.createElement("canvas"); sprite.width = sprite.height = 32;
  { const g = sprite.getContext("2d"), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, "rgba(255,248,224,1)"); r.addColorStop(0.25, "rgba(240,206,128,.55)"); r.addColorStop(1, "rgba(212,168,75,0)");
    g.fillStyle = r; g.fillRect(0, 0, 32, 32); g.fillStyle = "rgba(255,246,220,.9)"; g.fillRect(15.5, 2, 1, 28); g.fillRect(2, 15.5, 28, 1); }
  function find(img) {
    const w = 320, h = Math.round(w * SKY_H / SKY_W), c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data, L = (x, y) => { const i = (y * w + x) * 4; return d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; };
    const out = [];
    for (let y = 2; y < h - 2; y += 1) for (let x = 2; x < w - 2; x += 1) {
      const v = L(x, y); if (v < 175) continue;
      let peak = true; for (let j = -2; j <= 2 && peak; j++) for (let i = -2; i <= 2; i++) if ((i || j) && L(x + i, y + j) > v) { peak = false; break; }
      if (peak) out.push([x / w * SKY_W, y / h * SKY_H]);
    }
    let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    out.sort(() => rnd() - 0.5);
    pts = out.slice(0, 150).map(([x, y]) => ({ x, y, ph: rnd() * 6.28, sp: 0.6 + rnd() * 1.4, r: 5 + rnd() * 9 }));
  }
  function frame(t) {
    raf = 0;
    if (!visible || document.hidden || t - lastInput > 20000) return;
    raf = requestAnimationFrame(frame);
    if (t - last < 33) return; last = t;
    const sc = Math.max(W / SKY_W, H / SKY_H), ox = (W - SKY_W * sc) / 2, oy = (H - SKY_H * sc) * POS_Y, k = t / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = "lighter";
    for (const p of pts) {
      const a = Math.pow(Math.max(0, Math.sin(k * p.sp + p.ph)), 8); if (a < 0.02) continue;
      const r = p.r * (0.6 + a * 0.6); ctx.globalAlpha = a * 0.9;
      ctx.drawImage(sprite, ox + p.x * sc - r, oy + p.y * sc - r, r * 2, r * 2);
    }
  }
  addEventListener("scroll", wake, { passive: true });
  document.addEventListener("visibilitychange", wake);
  addEventListener("resize", () => { size(); wake(); });
  // after load and idle, so it never competes with the first paint
  const go = () => { const img = new Image(); img.src = "/assets/hero/sky-s.webp"; img.decode().then(() => { size(); find(img); wake(); }).catch(() => {}); };
  const idle = () => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 2500 }) : setTimeout(go, 1200));
  if (document.readyState === "complete") idle(); else addEventListener("load", idle, { once: true });
}
