// node scripts/hero-shots.mjs [prefix]   Hero, punch and story frames at 1440 and 390 into shots/ (needs npm start).
// Also writes web-src/assets/og.jpg from the 1200x630 hero when called with "og".
import { chromium } from "playwright-core";
const BASE = process.env.BASE || "http://127.0.0.1:5710", pre = process.argv[2] || "r";
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const errs = [];
const page = async (o) => { const c = await b.newContext(o), p = await c.newPage(); p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text())); return p; };
if (pre === "og") {
  const p = await page({ viewport: { width: 1200, height: 690 } });
  await p.goto(BASE + "/"); await p.waitForTimeout(1500);
  await p.addStyleTag({ content: ".nav,.launch{display:none!important}.hero{height:630px!important}.hero .note{display:none}" });
  await p.waitForTimeout(500); await p.locator("#hero").screenshot({ path: "web-src/assets/og.jpg", type: "jpeg", quality: 82 });
  await b.close(); process.exit();
}
for (const [vp, o] of [["d", { viewport: { width: 1440, height: 900 } }], ["m", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const p = await page(o);
  await p.goto(BASE + "/", { waitUntil: "load" }); if (vp === "d") await p.mouse.move(820, 380); await p.waitForTimeout(2500);
  await p.screenshot({ path: `shots/${pre}-hero-${vp}.png` });
  await p.locator("#punch").scrollIntoViewIfNeeded(); await p.waitForTimeout(900);
  await p.locator('[data-mark="for"]').click(); await p.waitForTimeout(1400);
  await p.locator("#punch").screenshot({ path: `shots/${pre}-punch-${vp}.png` });
  if (vp === "d") {
    const top = await p.evaluate(() => document.getElementById("count").offsetTop), h = await p.evaluate(() => document.getElementById("count").offsetHeight - innerHeight);
    for (const f of [0.05, 0.3, 0.55, 0.8, 0.97]) { await p.evaluate((y) => scrollTo(0, y), Math.round(top + h * f)); await p.waitForTimeout(700); await p.screenshot({ path: `shots/${pre}-story-${Math.round(f * 100)}.png` }); }
  }
  console.log(vp, "overflow", await p.evaluate(() => document.documentElement.scrollWidth - innerWidth));
}
console.log("errors", errs.length, errs.slice(0, 4).join(" | "));
await b.close();
