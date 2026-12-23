// Contract address and social links, set from /admin and rendered into every page. Saved in data/links.json.
// Saving needs the admin password (scrypt hash in data/admin.json, made by scripts/admin-password.mjs).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
const ADDR = /^0x[0-9a-fA-F]{40}$/, EMPTY = Object.freeze({ ca: "", x: "", pons: "", chart: "", github: "" });
const GITHUB = /^https:\/\/github\.com\/[\w.-]+(?:\/[\w.-]+)?\/?$/;
const MAX_FAILS = 5, WINDOW_MS = 15 * 60_000;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const link = (v) => v === "" || (/^https:\/\/[^\s"'<>]+$/.test(v) && v.length <= 300);

/** "@name", "name" or an x.com link becomes "name"; anything else is null. */
export function handleOf(v) {
  const m = String(v ?? "").trim().match(/^(?:https:\/\/(?:www\.)?(?:x|twitter)\.com\/|@)?([A-Za-z0-9_]{1,15})\/?$/);
  return m ? m[1] : null;
}
export function cleanLinks(b) {
  const s = (k) => String(b?.[k] ?? "").trim(), next = { ca: s("ca"), x: s("x"), pons: s("pons"), chart: s("chart"), github: s("github") };
  if (next.ca && !ADDR.test(next.ca)) return { error: "The CA must be 0x and 40 characters." };
  if (next.x) { next.x = handleOf(next.x); if (!next.x) return { error: "The X handle has up to 15 letters, numbers or underscores." }; }
  if (!link(next.pons) || !link(next.chart)) return { error: "Links must start with https://" };
  if (next.github && !GITHUB.test(next.github)) return { error: "The GitHub link must look like https://github.com/name/repo." };
  if (next.ca && !next.pons) next.pons = `https://ponsfamily.com/launchpad/${next.ca}`;
  return { links: next };
}
const ICONS = {
  ca: "M6 1h8.5L20 6.5V23H4V1zm7.5 2H6v18h12V7.5h-4.5zM8 11h8v2H8zm0 4h8v2H8z",
  x: "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z",
  github: "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${ICONS[k]}"/></svg>`;
/** One logo in the strip: a link when it is set, otherwise the dimmed logo with the word "soon". */
const social = (k, name, href) => href
  ? `<a class="ic" href="${esc(href)}" rel="noopener" aria-label="${name}" title="${name}">${icon(k)}</a>`
  : `<span class="ic soon" title="${name}: soon">${icon(k)}<span class="sr">${name}</span><span>soon</span></span>`;
const xUrl = (l) => (l.x ? `https://x.com/${l.x}` : "");
/** The strip on top of every page. The ticker, CA and buy link appear only once brand.json says launched: true. */
export function strip(l, brand) {
  const ticker = brand.ticker, launched = brand.launched === true && !!ticker;
  const row = `<span class="socials">${social("x", "X", xUrl(l))}${social("github", "GitHub", l.github)}</span>`;
  if (!l.ca || !launched) return `<div class="launch mono"><span class="ic">${icon("ca")}<b>CA</b></span><span>Posted here at launch</span>${row}</div>`;
  return `<div class="launch mono"><span class="ic">${icon("ca")}<b>$${esc(ticker)} CA</b></span><span class="ca">${esc(l.ca)}</span><button type="button" data-copy="${esc(l.ca)}">Copy</button><a href="${esc(l.pons)}" rel="noopener">Buy on Pons</a>${l.chart ? `<a href="${esc(l.chart)}" rel="noopener">Chart</a>` : ""}${row}</div>`;
}
/** Social links in the footer. Nothing is shown for a link that is not set. */
export function footLinks(l) {
  const item = (href, k, text) => (href ? `<li><a class="ic" href="${esc(href)}" rel="noopener">${icon(k)}${text}</a></li>` : "");
  return item(xUrl(l), "x", "X") + item(l.github, "github", "GitHub");
}
export function createLinks(dir, seed = {}) {
  const file = path.join(dir, "links.json"), authFile = path.join(dir, "admin.json"), fails = new Map();
  let cache = null, cachedAt = -1;
  const changedAt = () => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const read = () => {
    const at = changedAt();
    if (cache && at === cachedAt) return cache;
    cachedAt = at;
    let saved = {};
    if (fs.existsSync(file)) try { saved = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { console.error("[links] unreadable links.json, using brand.json:", e.message); }
    return (cache = cleanLinks({ ...EMPTY, ...seed, ...saved }).links ?? EMPTY);
  };
  const right = (pw) => {
    if (typeof pw !== "string" || !pw || pw.length > 200 || !fs.existsSync(authFile)) return false;
    const { salt, hash } = JSON.parse(fs.readFileSync(authFile, "utf8"));
    return crypto.timingSafeEqual(crypto.scryptSync(pw, Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
  };
  /** null when the password is right; otherwise [status, body]. Five wrong tries lock the address for 15 minutes. */
  function auth(ip, pw) {
    const now = Date.now(), f = fails.get(ip), n = f && now - f.t < WINDOW_MS ? f.n : 0;
    if (n >= MAX_FAILS) return [429, { error: "Too many wrong passwords. Wait 15 minutes." }];
    if (!right(pw)) { fails.set(ip, { n: n + 1, t: now }); return [401, { error: "Wrong password." }]; }
    fails.delete(ip);
    return null;
  }
  function save(ip, b) {
    const bad = auth(ip, b.password); if (bad) return bad;
    const { links, error } = cleanLinks(b);
    if (error) return [422, { error }];
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(links, null, 2)); fs.renameSync(file + ".tmp", file);
    cache = links; cachedAt = changedAt();
    return [200, { links }];
  }
  return { read, save, auth };
}
