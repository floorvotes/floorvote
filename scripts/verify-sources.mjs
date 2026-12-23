// node scripts/verify-sources.mjs  Opens every source link used on the site and checks that the phrase we rely on is there.
import { SEED_MOTIONS, SOURCES } from "../lib/motions.mjs";
const UA = { "user-agent": "floorvote-source-check/0.1" };
const text = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;|&#xa0;/gi, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;|&#x27;|&#39;/g, "'").replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/\s+/g, " ");
const CHECKS = {
  [SOURCES.rhjPage.url]: ["do not grant investors any legal or beneficial rights in, or against the issuer of, those underlying securities", "backed 1:1 by the corresponding underlying equity", "your token's multiplier increases"],
  [SOURCES.rhDocs.url]: ["does not grant investors any legal or beneficial rights", "uiMultiplier()", "ERC-8056"],
  [SOURCES.rhjDocs.url]: ["Robinhood Assets (Jersey) Limited"],
};
const PHRASES = {
  "cost-2027-say-on-pay": [["January 21, 2027", "PROPOSAL 3: ADVISORY VOTE TO APPROVE NAMED EXECUTIVE OFFICER COMPENSATION", "November 13, 2026", "Each share of common stock is entitled to one vote", "unanimously recommends that you vote FOR the approval, on an advisory basis"]],
  "msft-2026-chair-ceo": [["December 8, 2026", "6,294,324,822", "Board Chair and CEO Separation", "1,164,849,622", "3,970,358,823", "22.68"], ["Board Chair and CEO", "The Board of Directors recommends a vote AGAINST the proposal"]],
  "tsla-2026-say-on-pay": [["December 3, 2026", "2,514,222,593", "388,109,667"], ["executive compensation"]],
  "googl-2026-equal-voting": [["equal shareholder voting was not approved", "3,847,324,128", "8,502,953,219", "ten votes per share"], ["equal"]],
  "nvda-2026-simple-majority": [["June 24, 2026", "simple majority voting standard", "14,589,671,908", "2,210,282,205"], ["supermajority"]],
};
for (const m of SEED_MOTIONS) m.sources.forEach((s, i) => (CHECKS[s.url] = PHRASES[m.id][i] || []));
let bad = 0;
for (const [url, want] of Object.entries(CHECKS)) {
  let t = "", st = 0;
  try { const r = await fetch(url, { headers: url.includes("sec.gov") ? UA : { "user-agent": "Mozilla/5.0 (generic)" } }); st = r.status; t = text(await r.text()); } catch (e) { st = e.message; }
  const miss = want.filter((w) => !t.toLowerCase().includes(w.toLowerCase()));
  if (st !== 200 || miss.length) bad++;
  console.log(st === 200 && !miss.length ? "OK  " : "FAIL", st, url, miss.length ? "missing: " + miss.join(" / ") : `(${want.length} phrases)`);
  await new Promise((r) => setTimeout(r, 300));
}
console.log(bad ? `${bad} source(s) failed` : "all sources opened and matched");
process.exit(bad ? 1 : 0);
