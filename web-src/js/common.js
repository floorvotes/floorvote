// Shared page helpers. Everything user-supplied is put on the page with textContent, never innerHTML.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (v !== null && v !== false && v !== undefined) n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return n;
}
export async function api(url, body) {
  let r, j;
  try { r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); j = await r.json(); }
  catch { throw Object.assign(new Error("The site could not be reached. Nothing was saved."), { code: "net" }); }
  if (!r.ok) throw Object.assign(new Error(j.error || "Something went wrong. Nothing was saved."), { code: j.code, status: r.status });
  return j;
}
export const say = (t) => { const s = $("#say"); if (s) s.textContent = t; };
export const nf = (n, d = 0) => Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
/** 18-decimal integer string -> shares-equivalent text. */
export function shares(raw, d = 2) {
  const v = BigInt(raw || 0), whole = v / 10n ** 18n, frac = Number((v % 10n ** 18n) / 10n ** 12n) / 1e6;
  if (v > 0n && whole === 0n && frac < 0.0001) return "under 0.0001";
  return (Number(whole) + frac).toLocaleString("en-US", { minimumFractionDigits: whole > 999n ? 0 : d, maximumFractionDigits: whole > 999n ? 0 : 4 });
}
export const short = (a) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : "");
export const utc = (iso) => new Date(iso).toISOString().slice(0, 16).replace("T", " ") + " UTC";
export const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const EXPLORER = "https://robin.etherscan.io";

// live block chip in the nav; polls only while the tab is visible
export function chip() {
  const c = $("#block"); if (!c) return;
  const t = c.querySelector("span");
  const tick = async () => {
    if (document.hidden) return;
    try { const h = await api("/api/head"); t.textContent = `Block ${nf(h.block)}`; c.className = "chip mono on"; c.title = `Robinhood Chain, read ${new Date().toISOString().slice(11, 19)} UTC`; }
    catch { t.textContent = "Chain not answering"; c.className = "chip mono bad"; }
  };
  tick(); setInterval(tick, 12_000);
}
export function reveal() {
  if (reduced() || !("IntersectionObserver" in window)) return;
  document.documentElement.classList.add("js");
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
  $$(".rv").forEach((n) => io.observe(n));
}
export function copyButtons() {
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]"); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); const t = b.textContent; b.textContent = "Copied"; setTimeout(() => (b.textContent = t), 1400); } catch {}
  });
}
export function boot() { chip(); reveal(); copyButtons(); }

export const statusWord = (s) => ({ open: "Open", counting: "Counting", closed: "Closed", "not counted": "Not counted" })[s] || s;
/** One ledger row for a motion (home page and /motions). */
export function motionRow(m) {
  const real = m.realVote ? m.realVote.summary : m.origin === "holder" ? "Holder motion: not on the company ballot" : "Demo data";
  return el("a", { class: "mrow", href: `/motion/${m.id}` },
    el("span", { class: "tk" }, el("i", { "aria-hidden": "true" }), m.token),
    el("span", {}, el("h3", { text: m.title }), el("p", { class: "sub" }, `${m.company} / ${m.kind}`, m.demo ? " " : "", m.demo ? el("span", { class: "tag demo", text: "Demo" }) : null)),
    el("span", { class: "real", text: real }),
    el("span", { class: "st" }, `${statusWord(m.status)}`, el("br"), m.status === "open" ? `closes ${utc(m.closeAt)}` : m.status === "closed" ? "minutes published" : ""),
    el("span", { class: "n" }, String(m.ballots), el("small", { text: m.demo ? "demo ballots" : "ballots" })),
  );
}
