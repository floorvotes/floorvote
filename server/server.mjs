// Floorvote server: static pages, the meeting API, the demo ledger and the closing-block tally.
// It holds no wallet key and never sends a transaction. The only key it has signs the minutes text (EIP-191).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { BallotError } from "../lib/ballot.mjs";
import { createLog, writeJsonAtomic, readJson } from "../lib/store.mjs";
import { createMeeting, memoryLog, NOTICE } from "../lib/meeting.mjs";
import { createChainReader, RPCS } from "../lib/chain.mjs";
import { SEED_MOTIONS } from "../lib/motions.mjs";
import { demoMeeting, playDemo, SANDBOX_MOTION, DEMO_MOTION } from "../lib/demo-cycle.mjs";
import { createDemoLedger } from "../lib/demo.mjs";
import { createLinks, footLinks, strip } from "./links.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = process.env.DATA_DIR || path.join(ROOT, "data");
const WEB = process.env.WEB_DIR || path.join(ROOT, "web");
const PORT = +(process.env.PORT || 5710), HOST = process.env.HOST || "127.0.0.1";
const brandFile = path.join(ROOT, "brand.json");
const brand = () => readJson(brandFile, {});
const TOKENS = Object.fromEntries(readJson(path.join(ROOT, "config", "tokens.json")).tokens.map((t) => [t.symbol, t]));

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- keys and ledgers ----------
export async function createApp({ reader = createChainReader(), clock, data = DATA, rateLimits } = {}) {
  fs.mkdirSync(data, { recursive: true });
  const counter = (() => { const f = path.join(data, "counter-key.json"); let k = readJson(f); if (!k) { k = { privateKey: generatePrivateKey(), note: "Signs minutes text only. Holds nothing." }; writeJsonAtomic(f, k); } return privateKeyToAccount(k.privateKey); })();
  const realLog = createLog(path.join(data, "ballots.jsonl"));
  const real = createMeeting({ log: realLog, reader, tokens: TOKENS, seed: SEED_MOTIONS, counter, ...(clock ? { clock } : {}), onMinutes: (m) => writeJsonAtomic(path.join(data, "minutes", `${m.motion.id}.json`), m) });
  const demoLog = createLog(path.join(data, "demo.jsonl"));
  const demo = demoMeeting({ log: demoLog, counter });
  if (!demo.meeting.minutes(DEMO_MOTION.id)) {
    // the log only stores events, so a fresh ledger is replayed; once closed, minutes come from the log
    await playDemo(demo);
  }
  const links = createLinks(data, { ca: "", x: brand().x || "", github: brand().github || "" });

  // ---------- rate limits ----------
  const LIMITS = { ballot: [30, 600], propose: [5, 60], sandbox: [120, 3000], read: [900, 20000], ...rateLimits };
  const buckets = new Map();
  function clientIp(req) {
    const peer = req.socket.remoteAddress || "?", local = /^(::1|127\.|::ffff:127\.)/.test(peer);
    const raw = (local && String(req.headers["x-forwarded-for"] || "").split(",").pop().trim()) || peer;
    return raw.includes(":") && !raw.includes(".") ? raw.split(":").slice(0, 4).join(":") : raw;
  }
  function limited(req, kind) {
    const win = kind === "propose" ? 3_600_000 : 60_000, [perIp, global] = LIMITS[kind], now = Date.now();
    const b = buckets.get(kind) || { hits: new Map(), total: [] }; buckets.set(kind, b);
    const ip = clientIp(req), list = (b.hits.get(ip) || []).filter((t) => now - t < win);
    b.total = b.total.filter((t) => now - t < win);
    if (list.length >= perIp || b.total.length >= global) return true;
    list.push(now); b.total.push(now); b.hits.set(ip, list);
    if (b.hits.size > 5000) for (const [k, v] of b.hits) if (now - v.at(-1) > win) b.hits.delete(k);
    return false;
  }

  // ---------- sandboxes (refusals panel) ----------
  const sandboxes = new Map();
  function sandbox(sid) {
    if (typeof sid !== "string" || !/^[a-zA-Z0-9_-]{8,40}$/.test(sid)) throw new BallotError("shape", "Bad sandbox id.");
    let s = sandboxes.get(sid);
    if (!s) {
      if (sandboxes.size >= 500) { const oldest = [...sandboxes.entries()].sort((a, b) => a[1].at - b[1].at)[0]; sandboxes.delete(oldest[0]); }
      s = { ...demoMeeting({ log: memoryLog(), counter, motion: SANDBOX_MOTION, ledger: createDemoLedger() }), at: Date.now() };
      sandboxes.set(sid, s);
    }
    s.at = Date.now();
    return s;
  }
  setInterval(() => { for (const [k, v] of sandboxes) if (Date.now() - v.at > 15 * 60_000) sandboxes.delete(k); }, 60_000).unref();

  // ---------- tally watcher ----------
  const nowFn = clock || (async () => Date.now());
  const watch = { lastRun: null, lastError: null, closed: [] };
  async function tick() {
    watch.lastRun = new Date().toISOString();
    for (const id of real.motionIds()) {
      const m = real.motion(id);
      if (real.minutes(id) || (await nowFn()) < Date.parse(m.closeAt)) continue;
      try { const min = await real.close(id); if (min) watch.closed.push({ id, status: min.status, block: min.closing.block }); } catch (e) { watch.lastError = `${id}: ${e.shortMessage || e.message}`; }
    }
  }
  const provCache = new Map();
  async function provisional(id) {
    const hit = provCache.get(id);
    if (hit && Date.now() - hit.at < 20_000) return hit.v;
    const v = await real.provisional(id).catch(() => null);
    provCache.set(id, { at: Date.now(), v });
    return v;
  }
  const tokCache = new Map();
  const pick = (id) => (id.startsWith("demo-") ? demo.meeting : real);

  // ---------- http ----------
  const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
  const PAGES = { "/": "index.html", "/motions": "motions.html", "/verify": "verify.html", "/docs": "docs.html", "/status": "status.html", "/admin": "admin.html" };
  const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
  const MAX_BODY = 12_000;
  function send(req, res, status, body, type, extra = {}) {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
    const h = { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", ...extra };
    if (type.startsWith("text/html")) h["content-security-policy"] = CSP;
    const br = buf.length > 1024 && /br/.test(req.headers["accept-encoding"] || "") && /text|json|javascript|svg/.test(type);
    if (br) { h["content-encoding"] = "br"; h.vary = "accept-encoding"; }
    res.writeHead(status, h);
    res.end(req.method === "HEAD" ? undefined : br ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : buf);
  }
  const big = (k, v) => (typeof v === "bigint" ? String(v) : v);
  const json = (req, res, obj, status = 200, extra) => send(req, res, status, JSON.stringify(obj, big), "application/json", extra);
  async function body(req) {
    const parts = []; let n = 0;
    for await (const d of req) { n += d.length; if (n > MAX_BODY) throw new BallotError("size", "Request too large.", 413); parts.push(d); }
    let o; try { o = JSON.parse(Buffer.concat(parts).toString() || "{}"); } catch { throw new BallotError("shape", "The request is not JSON.", 400); }
    if (!o || typeof o !== "object" || Array.isArray(o)) throw new BallotError("shape", "The request is not an object.", 400);
    return o;
  }
  const cache = new Map();
  function page(f, title) {
    const full = path.join(WEB, f);
    if (!full.startsWith(WEB + path.sep) || !fs.existsSync(full)) return null;
    const l = links.read(), b = brand(), key = full + fs.statSync(full).mtimeMs + JSON.stringify(l) + b.launched;
    let html = cache.get(key);
    if (!html) { html = fs.readFileSync(full, "utf8").replace("<!--LINKS-->", () => strip(l, b)).replace("<!--SOCIAL-->", () => footLinks(l)); cache.set(key, html); if (cache.size > 200) cache.clear(); }
    if (!title) return html;
    const t = esc(title.replace(/^Minutes: /, ""));
    return html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)} - Floorvote</title>`).replace(/(id="(?:m|n)-title"[^>]*>)Reading the (?:motion|minutes)</, (_, a) => `${a}${t}<`);
  }
  function file(req, res, p) {
    const f = path.join(WEB, p);
    if (!f.startsWith(WEB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return false;
    const ext = path.extname(f);
    const hashed = /-[A-Z0-9]{8}\.js$/.test(f) || ext === ".woff2" || p.startsWith("/assets/");
    send(req, res, 200, fs.readFileSync(f), TYPES[ext] || "application/octet-stream", { "cache-control": hashed ? "public, max-age=31536000, immutable" : "no-cache" });
    return true;
  }

  const POST = {
    async "/api/ballot"(b, req) {
      if (limited(req, "ballot")) return [429, { error: "Too many ballots from this address. Try again in a minute.", code: "rate" }];
      const out = await pick(String(b.motion || "")).castBallot(b);
      provCache.delete(b.motion);
      return [200, out];
    },
    async "/api/proposals"(b, req) {
      if (limited(req, "propose")) return [429, { error: "Too many motions from this address. Try again in an hour.", code: "rate" }];
      return [200, await real.propose(b, { id: "h-" + crypto.randomBytes(5).toString("hex") })];
    },
    async "/api/sandbox/ballot"(b, req) {
      if (limited(req, "sandbox")) return [429, { error: "Slow down a little.", code: "rate" }];
      const s = sandbox(b.sid);
      // a refusal is the expected answer here, so it comes back as 200 with { accepted: false, refused }
      try { return [200, await s.meeting.castBallot({ ...b.ballot, motion: SANDBOX_MOTION.id })]; }
      catch (e) { if (e instanceof BallotError && e.status === 422) return [200, { accepted: false, refused: { code: e.code, message: e.message } }]; throw e; }
    },
    async "/api/sandbox/transfer"(b, req) {
      if (limited(req, "sandbox")) return [429, { error: "Slow down a little.", code: "rate" }];
      const s = sandbox(b.sid);
      try { const blk = s.ledger.transfer(b.from, b.to, s.ledger.rawAt(b.from, 1n << 60n)); return [200, { block: String(blk.number), moved: true }]; }
      catch (e) { throw new BallotError("transfer", e.message); }
    },
    async "/api/sandbox/close"(b, req) {
      if (limited(req, "sandbox")) return [429, { error: "Slow down a little.", code: "rate" }];
      const s = sandbox(b.sid);
      s.ledger.advanceTo(115n);
      return [200, await s.meeting.close(SANDBOX_MOTION.id)];
    },
    async "/api/links"(b, req) { return links.save(clientIp(req), b); },
    async "/api/admin/pending"(b, req) {
      const bad = links.auth(clientIp(req), b.password); if (bad) return bad;
      return [200, { pending: real.pending() }];
    },
    async "/api/admin/review"(b, req) {
      const bad = links.auth(clientIp(req), b.password); if (bad) return bad;
      return [200, { proposal: real.review(String(b.id || ""), b.decision, b.closeAt) }];
    },
  };

  async function status() {
    let chain = null, err = null;
    try { const h = await reader.head(); chain = { block: String(h.number), timestamp: h.timestamp, lagSec: Math.round(Date.now() / 1000 - h.timestamp) }; } catch (e) { err = e.shortMessage || e.message; }
    return { ok: !!chain, chain, chainError: err, rpcs: RPCS, counter: counter.address, motions: await real.list(), demo: await demo.meeting.list(), watcher: watch, log: { file: "data/ballots.jsonl", events: realLog.events.length, tornLinesDropped: realLog.dropped }, sandboxes: sandboxes.size, notice: NOTICE, time: new Date().toISOString() };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x"), p = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
      if (p === "/api/links" && req.method === "GET") return json(req, res, links.read());
      if (Object.hasOwn(POST, p)) {
        if (req.method !== "POST") return json(req, res, { error: "POST only" }, 405);
        const [st, out] = await POST[p](await body(req), req);
        return json(req, res, out, st);
      }
      if (req.method !== "GET" && req.method !== "HEAD") return json(req, res, { error: "method not allowed" }, 405);
      if (limited(req, "read") && p.startsWith("/api/")) return json(req, res, { error: "Too many requests. Try again in a minute.", code: "rate" }, 429);
      if (p === "/api/motions") return json(req, res, { real: await real.list(), demo: await demo.meeting.list(), counter: counter.address });
      let m;
      if ((m = p.match(/^\/api\/motion\/([a-z0-9-]{1,64})$/))) {
        const id = m[1], mt = pick(id), d = await mt.detail(id);
        if (!d) return json(req, res, { error: "unknown motion" }, 404);
        const prov = mt === real && d.status === "open" ? await provisional(id) : null;
        return json(req, res, { ...d, provisional: prov, counter: counter.address });
      }
      if ((m = p.match(/^\/api\/minutes\/([a-z0-9-]{1,64})(\.json)?$/))) {
        const mn = pick(m[1]).minutes(m[1]);
        if (!mn) return json(req, res, { error: "No minutes yet: this motion has not closed." }, 404);
        return json(req, res, mn, 200, m[2] ? { "content-disposition": `attachment; filename="floorvote-minutes-${m[1]}.json"` } : {});
      }
      if (p === "/api/tokens") return json(req, res, { tokens: Object.values(TOKENS) });
      if (p === "/api/head") { const h = await reader.head(); return json(req, res, { block: String(h.number), timestamp: h.timestamp }); }
      if ((m = p.match(/^\/api\/token\/([A-Z]{1,6})$/))) {
        const t = TOKENS[m[1]]; if (!t) return json(req, res, { error: "not on the stock token list" }, 404);
        const hit = tokCache.get(t.symbol);
        if (hit && Date.now() - hit.at < 60_000) return json(req, res, hit.v);
        const h = await reader.head(), r = await reader.balancesAt(t.address, [], h.number);
        const v = { ...t, block: String(h.number), timestamp: h.timestamp, multiplier: String(r.multiplier), supply: String(r.supply), supplyUI: String(r.supplyUI) };
        tokCache.set(t.symbol, { at: Date.now(), v });
        return json(req, res, v);
      }
      if (p === "/api/status") return json(req, res, await status());
      if (p === "/api/refused") return json(req, res, { demo: demo.meeting.refused() });
      if (p === "/api/links") return json(req, res, links.read());
      if (p === "/healthz") return json(req, res, { ok: true });
      if (p.startsWith("/api/")) return json(req, res, { error: "unknown endpoint" }, 404);
      if ((m = p.match(/^\/(motion|minutes)\/([a-z0-9-]{1,64})$/))) {
        const mo = pick(m[2]).motion(m[2]);
        const html = page(`${m[1]}.html`, mo ? `${m[1] === "minutes" ? "Minutes: " : ""}${mo.title}` : "Unknown motion");
        if (html) return send(req, res, mo ? 200 : 404, html, "text/html; charset=utf-8");
      }
      if (PAGES[p]) {
        const html = page(PAGES[p]);
        if (html) return send(req, res, 200, html, "text/html; charset=utf-8", p === "/admin" ? { "x-robots-tag": "noindex, nofollow" } : {});
      }
      if (file(req, res, p)) return;
      const nf = page("404.html");
      return send(req, res, 404, nf || "not found", "text/html; charset=utf-8");
    } catch (e) {
      if (e instanceof BallotError) return json(req, res, { error: e.message, code: e.code }, e.status);
      if (e instanceof URIError) return json(req, res, { error: "bad path" }, 400);
      console.error("[error]", req.url, e.shortMessage || e.message);
      return json(req, res, { error: "The chain did not answer. Nothing was saved. Try again in a moment." }, 502);
    }
  });
  return { server, real, demo, tick, counter, close: () => { server.close(); realLog.close(); demoLog.close(); } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await createApp();
  app.server.listen(PORT, HOST, () => console.log(`floorvote on http://${HOST}:${PORT}  counter ${app.counter.address}`));
  const loop = () => app.tick().catch((e) => console.error("[tick]", e.message)).finally(() => setTimeout(loop, 15_000));
  loop();
}
