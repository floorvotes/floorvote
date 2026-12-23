// node scripts/shots.mjs [still]   Screens of every page at 1440 and 390 into shots/, plus console errors and overflow.
// "still" renders the WebGL hero once and saves web-src/assets/hero-still.jpg and og.jpg (the phone/no-WebGL image).
import { chromium } from "playwright-core";
const BASE = process.env.BASE || "http://127.0.0.1:5710";
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] });
if (process.argv[2] === "still") {
  const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
  await p.goto(BASE + "/?still"); await p.waitForFunction(() => document.documentElement.classList.contains("gl"), null, { timeout: 30000 });
  await p.addStyleTag({ content: ".launch,.nav,.copy,.readout,.hint,.still{display:none!important}.hero{min-height:1000px!important}" });
  await p.evaluate(() => dispatchEvent(new Event("resize"))); await p.waitForTimeout(1500);
  await p.locator("#stage").screenshot({ path: "web-src/assets/hero-still.jpg", type: "jpeg", quality: 82 });
  await p.setViewportSize({ width: 1200, height: 630 }); await p.evaluate(() => dispatchEvent(new Event("resize"))); await p.waitForTimeout(800);
  await p.locator("#stage").screenshot({ path: "web-src/assets/og.jpg", type: "jpeg", quality: 82 });
  await b.close(); process.exit();
}
const PAGES = [["home", "/"], ["motions", "/motions"], ["motion", "/motion/msft-2026-chair-ceo"], ["demo", "/motion/demo-cycle"], ["minutes", "/minutes/demo-cycle"], ["verify", "/verify?id=demo-cycle"], ["docs", "/docs"], ["status", "/status"], ["admin", "/admin"], ["404", "/nope"]];
const only = process.argv[2] ? process.argv[2].split(",") : null;
const jobs = [];
for (const [vp, o] of [["d", { viewport: { width: 1440, height: 900 } }], ["m", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) for (const [n, u] of PAGES) if (!only || only.includes(n)) jobs.push(async () => {
  const c = await b.newContext(o), p = await c.newPage(), err = [];
  p.on("pageerror", (e) => err.push(e.message)); p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) err.push(m.text()); });
  p.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("/nope")) err.push(`${r.status()} ${r.url()}`); });
  await p.goto(BASE + u, { waitUntil: "load" }); if (vp === "d") await p.mouse.move(900, 420); await p.waitForTimeout(n === "home" ? 4500 : 2000);
  await p.screenshot({ path: `shots/${n}-${vp}.png` });
  if (n === "home") { const h = await p.evaluate(() => document.body.scrollHeight); const N = vp === "d" ? 12 : 12; for (let i = 1; i <= N; i++) { await p.evaluate((y) => scrollTo(0, y), Math.round((h - o.viewport.height) * i / N)); await p.waitForTimeout(800); await p.screenshot({ path: `shots/home-${vp}-${String(i).padStart(2, "0")}.png` }); } }
  else await p.screenshot({ path: `shots/${n}-${vp}-full.png`, fullPage: true });
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(vp, n.padEnd(8), "overflow", over, "errors", err.length, err.slice(0, 3).join(" | ").slice(0, 300)); await c.close();
});
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); })); await b.close();
