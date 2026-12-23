import { $, $$, el, api, boot, shares, nf, reduced, motionRow, say } from "./common.js";
import { renderChecks } from "./verify-ui.js";
import { startHero } from "./hero.js";
boot();
startHero($("#hero"));

// ---------- punch: the card is cut with a CSS mask; the punched disc flies into the mosaic as one gold bead ----------
const ro = { state: $("#ro-state"), note: $("#ro-note") }, pc = $("#punchcard"), sock = $("#sock"), cap = $("#beads-cap");
let realBallots = null, domMarks = [], domNonce = 1;
const capText = (kind) => {
  const real = realBallots === null ? "reading" : nf(realBallots);
  cap.replaceChildren(el("b", { text: kind ? `Your mark: ${kind.toUpperCase()}.` : "Demo bead." }), kind ? " A preview bead, kept in this browser, never counted." : " An empty socket waits for your mark.", ` Real ballots so far: ${real}.`);
};
function landed(kind, replaced) {
  sock.classList.add("full"); capText(kind);
  ro.state.textContent = `Marked ${kind.toUpperCase()}`; ro.state.classList.add("mark");
  ro.note.textContent = replaced ? `A punched card cannot be un-punched. A wallet can: card ${domNonce} replaces the last one, as a higher nonce does.` : "Preview only. On a motion page your wallet signs this as a ballot.";
  say(`${ro.state.textContent}. Demo bead set in the mosaic.`);
}
function fly(from, kind, replaced) {
  const a = from.getBoundingClientRect(), b = sock.getBoundingClientRect();
  if (reduced() || !a.width || !b.width) return landed(kind, replaced);
  const chad = el("span", { class: "chad", "aria-hidden": "true" }); document.body.append(chad);
  const x0 = a.left + a.width / 2 - 15, y0 = a.top + a.height / 2 - 15, x1 = b.left + b.width / 2 - 15, y1 = b.top + b.height / 2 - 15;
  const mx = (x0 + x1) / 2, my = Math.min(y0, y1) - 140;
  sock.classList.remove("full");
  chad.animate([
    { transform: `translate(${x0}px,${y0}px) scale(1)` },
    { transform: `translate(${mx}px,${my}px) scale(1.25)`, offset: 0.55 },
    { transform: `translate(${x1}px,${y1}px) scale(1)` },
  ], { duration: 900, easing: "cubic-bezier(.3,.6,.2,1)" }).finished.then(() => { chad.remove(); landed(kind, replaced); });
}
function domPunch(kind) {
  if (domMarks.includes(kind)) return;
  const btn = pc.querySelector(`[data-mark="${kind}"]`), b = btn.querySelector("i");
  // mask coordinates live in the card's own unrotated box, so use offsets, not screen rects
  const x = b.offsetLeft + b.offsetWidth / 2, y = b.offsetTop + b.offsetHeight / 2; // offsetParent is the card
  const replaced = domMarks.length > 0;
  const apply = () => {
    domMarks = [kind];
    const m = `radial-gradient(circle at ${x}px ${y}px, transparent 13px, #000 13.6px)`;
    pc.style.webkitMaskImage = pc.style.maskImage = m;
    b.style.borderColor = "var(--golddk)"; b.style.borderWidth = "3px";
    fly(b, kind, replaced);
  };
  if (replaced) {
    domNonce += 1; pc.style.opacity = 0;
    setTimeout(() => { pc.style.webkitMaskImage = pc.style.maskImage = ""; pc.querySelectorAll("i").forEach((i) => (i.style.cssText = "")); pc.style.opacity = 1; apply(); }, 260);
  } else apply();
}
pc.addEventListener("click", (e) => { const b = e.target.closest("[data-mark]"); if (b) domPunch(b.dataset.mark); });

// ---------- scroll story: a 2D canvas, drawn only on scroll, loaded on approach (desktop only) ----------
const story = $("#count"), dashes = $$("#prog i"), steps = $$("#count .step"), canvas = $("#scene2");
let scene = null;
const staged = () => getComputedStyle(canvas).display !== "none";
function onScroll() {
  const r = story.getBoundingClientRect(), total = r.height - (innerHeight - 60);
  const p = Math.min(Math.max((60 - r.top) / Math.max(total, 1), 0), 1), cur = Math.min(3, Math.floor(p * 4));
  dashes.forEach((d, i) => d.classList.toggle("on", i <= cur && r.top < innerHeight * 0.5));
  steps.forEach((s, i) => s.classList.toggle("on", !staged() || i === cur));
  if (scene) scene.setProgress(p);
}
if (staged() && "IntersectionObserver" in window) {
  const so = new IntersectionObserver(async (es) => {
    if (!es.some((e) => e.isIntersecting)) return;
    so.disconnect();
    const { createStory } = await import("./story.js");
    const s = createStory(canvas, steps[0]); await s.ok; scene = s; onScroll(); scene.redraw();
  }, { rootMargin: "400px" });
  so.observe(story);
}
addEventListener("scroll", onScroll, { passive: true });
addEventListener("resize", onScroll, { passive: true });
onScroll();

// ---------- live facts and motions ----------
(async () => {
  try {
    const t = await api("/api/token/MSFT");
    $("#f-msft").textContent = shares(t.supplyUI, 0);
    $("#f-msft-s").textContent = `totalSupplyUI() at block ${nf(t.block)}, multiplier ${(Number(t.multiplier) / 1e18).toFixed(6)}`;
  } catch { $("#f-msft").textContent = "not read"; $("#f-msft-s").textContent = "The chain did not answer just now."; }
  try {
    const j = await api("/api/motions"), box = $("#motions");
    realBallots = j.real.reduce((s, m) => s + m.ballots, 0); $("#f-ballots").textContent = nf(realBallots); capText(domMarks[0]);
    box.replaceChildren(...j.real.map((m) => motionRow(m)), ...j.demo.map((m) => motionRow(m)));
  } catch (e) { $("#motions").replaceChildren(el("p", { class: "empty", text: e.message })); $("#f-ballots").textContent = "not read"; $("#b-real").textContent = "not read"; }
})();

// ---------- refusals: real requests against a private copy of the demo ledger ----------
let sid = null, lib = null;
const newSid = () => (sid = (crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now()).replace(/-/g, "").slice(0, 24));
async function libs() {
  if (lib) return lib;
  const [{ demoAccount }, { ballotTypedData, CHOICE_NAMES }, { generatePrivateKey, privateKeyToAccount }] = await Promise.all([import("../../lib/demo.mjs"), import("../../lib/ballot.mjs"), import("viem/accounts")]);
  const sign = async (acc, choice, nonce) => { const b = { motion: "demo-sandbox", choice, wallet: acc.address, nonce: String(nonce) }; return { ...b, sig: await acc.signTypedData(ballotTypedData(b)) }; };
  return (lib = { demoAccount, sign, CHOICE_NAMES, fresh: () => privateKeyToAccount(generatePrivateKey()) });
}
const send = (ballot) => api("/api/sandbox/ballot", { sid, ballot }).then((r) => (r.accepted ? { ok: true, r } : { ok: false, e: r.refused }), (e) => ({ ok: false, e }));
function show(id, ok, ...parts) {
  const o = $("#o-" + id); o.className = "out " + (ok ? "yes" : "no");
  o.replaceChildren(...parts.flatMap((p, i) => (i ? [el("br"), p] : [p])));
}
const said = (res) => (res.ok ? el("span", {}, el("b", { text: "Accepted" }), ` / provisional weight ${shares(res.r.provisional.weight)}`) : el("span", {}, el("b", { text: `Refused: ${res.e.code}` }), ` / ${res.e.message}`));
const TRIES = {
  async empty() {
    const L = await libs(), acc = L.fresh(), res = await send(await L.sign(acc, 1, Date.now()));
    show("empty", res.ok, `new wallet ${acc.address.slice(0, 10)}... signed FOR`, said(res));
  },
  async edit() {
    const L = await libs(), b = await L.sign(L.demoAccount("ada"), 1, Date.now()), res = await send({ ...b, choice: 2 });
    show("edit", res.ok, "Ada signed FOR; the page sent AGAINST", said(res));
  },
  async replay() {
    const L = await libs(), b = await L.sign(L.demoAccount("ada"), 1, Date.now()), a = await send(b), r2 = await send(b);
    show("replay", r2.ok, el("span", {}, "first send: ", said(a)), el("span", {}, "same bytes again: ", said(r2)));
  },
  async move() {
    const L = await libs(), cleo = L.demoAccount("cleo"), eli = L.demoAccount("eli"), n = Date.now();
    const a = await send(await L.sign(cleo, 1, n));
    await api("/api/sandbox/transfer", { sid, from: cleo.address, to: eli.address });
    const b = await send(await L.sign(eli, 1, n + 1));
    const m = await api("/api/sandbox/close", { sid });
    const w = (addr) => m.ballots.find((x) => x.wallet === addr);
    show("move", true, el("span", {}, "Cleo votes: ", said(a)), "Cleo moves 1,200 tokens to Eli", el("span", {}, "Eli votes: ", said(b)),
      el("span", {}, el("b", { text: `Closed at block ${m.closing.block}` }), ` / Cleo ${shares(w(cleo.address)?.weight || 0)} (${w(cleo.address)?.note || "no ballot"}), Eli ${shares(w(eli.address)?.weight || 0)}, FOR total ${shares(m.totals.for)} in your copy${BigInt(m.totals.for) > BigInt(w(eli.address)?.weight || 0) ? " (includes Ada from refusal 03)" : ""}`));
    newSid(); // that copy is closed; the next try gets a fresh one
  },
};
newSid();
$$("[data-try]").forEach((b) => b.addEventListener("click", async () => {
  b.disabled = true; const o = $("#o-" + b.dataset.try); o.textContent = "Sending...";
  try { await TRIES[b.dataset.try](); } catch (e) { show(b.dataset.try, false, e.message); }
  b.disabled = false;
}));

// ---------- verify in the browser ----------
async function verifyObj(m, label) {
  $("#v-title").textContent = label;
  const [{ verifyMinutes }, s] = await Promise.all([import("../../lib/ballot.mjs"), api("/api/motions").catch(() => ({}))]);
  const r = await verifyMinutes(m, { counter: s.counter });
  renderChecks($("#v-checks"), r);
  say(r.ok ? "All checks passed." : "Some checks failed.");
}
const verifyDemo = async () => { const m = await api("/api/minutes/demo-cycle"); await verifyObj(m, "Demo minutes, demo-cycle, re-checked in this browser just now"); };
$("#v-demo").addEventListener("click", verifyDemo);
// run once on approach so the panel shows a real result instead of a waiting state
if ("IntersectionObserver" in window) { const vo = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { vo.disconnect(); verifyDemo().catch(() => {}); } }, { rootMargin: "200px" }); vo.observe($("#verify")); }
const drop = $("#v-drop"), readFile = async (f) => { try { await verifyObj(JSON.parse(await f.text()), `Your file: ${f.name}`); } catch { renderChecks($("#v-checks"), { checks: [{ name: "file", ok: false, detail: "That file is not JSON." }] }); } };
$("#v-file").addEventListener("change", (e) => e.target.files[0] && readFile(e.target.files[0]));
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0]); });
