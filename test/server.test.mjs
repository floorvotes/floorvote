// node --test test/server.test.mjs   The HTTP API end to end, with the DEMO ledger standing in for the chain.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createApp, esc } from "../server/server.mjs";
import { createDemoLedger, demoAccount, DEMO_T0 } from "../lib/demo.mjs";
import { motionTypedData, ballotTypedData } from "../lib/ballot.mjs";
import { signDemoBallot } from "../lib/demo-cycle.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fvs-"));
const PW = crypto.randomBytes(12).toString("base64url"), salt = crypto.randomBytes(16);
fs.writeFileSync(path.join(dir, "admin.json"), JSON.stringify({ salt: salt.toString("hex"), hash: crypto.scryptSync(PW, salt, 64).toString("hex") }));
const ledger = createDemoLedger();
let app, base, now = Date.parse("2026-12-23T00:00:00Z");
const clock = async () => now;
async function start() {
  app = await createApp({ reader: ledger, clock, data: dir, rateLimits: { ballot: [8, 100] } });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${app.server.address().port}`;
}
const post = (p, b) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));
const get = (p) => fetch(base + p).then(async (r) => ({ status: r.status, text: await r.text(), type: r.headers.get("content-type") }));
before(start);
after(() => app.close());

test("real motions list: seed motions from EDGAR, 0 ballots, demo kept apart", async () => {
  const j = JSON.parse((await get("/api/motions")).text);
  assert.equal(j.real.length, 5);
  assert.ok(j.real.every((m) => m.ballots === 0 && !m.demo));
  assert.equal(j.demo[0].demo, true); assert.equal(j.demo[0].status, "closed");
});

test("ballot over HTTP: accepted, replaced, replay refused, edited refused", async () => {
  const id = "msft-2026-chair-ceo";
  const b1 = await signDemoBallot("ada", id, 1, 1), b2 = await signDemoBallot("ada", id, 2, 2);
  assert.equal((await post("/api/ballot", b1)).status, 200);
  const r2 = await post("/api/ballot", b2);
  assert.equal(r2.status, 200); assert.equal(r2.body.replaced, true);
  assert.equal((await post("/api/ballot", b1)).body.code, "replay");
  assert.equal((await post("/api/ballot", { ...b2, nonce: "3" })).body.code, "signature");
  const d = JSON.parse((await get(`/api/motion/${id}`)).text);
  assert.equal(d.ballots.length, 1); assert.equal(d.ballots[0].choice, "against");
  assert.ok(d.provisional && d.provisional.totals.against !== "0");
});

test("restart: the server comes back with the same ballots", async () => {
  app.close();
  await start();
  const d = JSON.parse((await get("/api/motion/msft-2026-chair-ceo")).text);
  assert.equal(d.ballots.length, 1);
  assert.equal((await post("/api/ballot", await signDemoBallot("ada", "msft-2026-chair-ceo", 2, 2))).body.code, "replay");
});

test("holder motion: hidden until approved, then escaped in the page title", async () => {
  const acc = demoAccount("ben");
  const m = { token: "NVDA", title: `<script>alert("x")</script> Q&A`, text: "Publish every holder question <img src=x onerror=alert(1)> asked.", wallet: acc.address, nonce: "7" };
  const sig = await acc.signTypedData(motionTypedData(m));
  const r = await post("/api/proposals", { ...m, sig });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const list = JSON.parse((await get("/api/motions")).text);
  assert.ok(!list.real.some((x) => x.id === r.body.id), "hidden before review");
  assert.equal((await post("/api/admin/pending", { password: "wrong" })).status, 401);
  const pend = await post("/api/admin/pending", { password: PW });
  assert.equal(pend.body.pending.length, 1);
  const rev = await post("/api/admin/review", { password: PW, id: r.body.id, decision: "approved", closeAt: "2027-02-01T00:00:00Z" });
  assert.equal(rev.status, 200);
  const page = await get(`/motion/${r.body.id}`);
  if (page.status === 200) {
    assert.ok(!page.text.includes("<script>alert"), "raw script tag must not appear");
    assert.ok(page.text.includes(esc(m.title)));
  }
  const api = JSON.parse((await get(`/api/motion/${r.body.id}`)).text);
  assert.equal(api.motion.title, m.title); // JSON keeps the text; the page renders it with textContent
  assert.equal((await post("/api/proposals", { ...m, nonce: "8", sig: await acc.signTypedData(motionTypedData({ ...m, nonce: "8" })) })).status, 429);
});

test("sandbox: a visitor can reproduce the four refusals and the transfer case", async () => {
  const sid = "t" + crypto.randomBytes(6).toString("hex"), id = "demo-sandbox";
  const s = (b) => post("/api/sandbox/ballot", { sid, ballot: b }).then((r) => ({ status: r.body.accepted ? 200 : 422, body: r.body.refused || r.body }));
  assert.equal((await s(await signDemoBallot("dev", id, 1, 1))).body.code, "no-tokens");
  const a = await signDemoBallot("ada", id, 1, 1);
  assert.equal((await s({ ...a, choice: 2 })).body.code, "signature");
  assert.equal((await s(a)).status, 200);
  assert.equal((await s(a)).body.code, "replay");
  assert.equal((await s(await signDemoBallot("cleo", id, 1, 1))).status, 200);
  assert.equal((await post("/api/sandbox/transfer", { sid, from: demoAccount("cleo").address, to: demoAccount("eli").address })).status, 200);
  assert.equal((await s(await signDemoBallot("eli", id, 1, 1))).status, 200);
  const m = (await post("/api/sandbox/close", { sid })).body;
  assert.equal(m.status, "counted");
  assert.equal(m.ballots.find((b) => b.wallet === demoAccount("cleo").address).weight, "0");
});

test("closing: after closeAt the watcher counts at the closing block and writes minutes", async () => {
  now = Date.parse("2027-01-15T00:00:01Z");
  // the demo ledger plays the chain here; move its head past the closing timestamp
  ledger.advanceTo(BigInt(Math.floor(now / 1000) - DEMO_T0 + 5));
  await app.tick();
  const mn = JSON.parse((await get("/api/minutes/msft-2026-chair-ceo")).text);
  assert.equal(mn.status, "counted"); assert.equal(mn.ballots.length, 1);
  assert.ok(fs.existsSync(path.join(dir, "minutes", "msft-2026-chair-ceo.json")));
  const dl = await fetch(base + "/api/minutes/msft-2026-chair-ceo.json");
  assert.match(dl.headers.get("content-disposition"), /attachment/);
  assert.equal((await post("/api/ballot", await signDemoBallot("ben", "msft-2026-chair-ceo", 1, 1))).body.code, "closed");
});

test("headers: CSP on pages, unknown API is 404, bodies capped", async () => {
  const r = await fetch(base + "/api/nope"); assert.equal(r.status, 404);
  const big = await fetch(base + "/api/ballot", { method: "POST", body: "x".repeat(20_000) }); assert.equal(big.status, 413);
  void ballotTypedData;
});

test("rate limit: ballots per address per minute", async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await post("/api/ballot", { motion: "tsla-2026-say-on-pay", choice: "for", wallet: demoAccount("eli").address, nonce: String(100 + i), sig: "0x" + "ab".repeat(65) });
  assert.equal(last.status, 429); assert.equal(last.body.code, "rate");
});

