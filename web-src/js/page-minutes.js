import { $, el, api, boot, shares, short, utc, nf, EXPLORER, say } from "./common.js";
import { renderChecks } from "./verify-ui.js";
import { verifyMinutes, CHOICE_NAMES } from "../../lib/ballot.mjs";
boot();
const id = location.pathname.split("/").pop();
let mn = null, counter = null;

(async () => {
  try { [mn, { counter }] = await Promise.all([api(`/api/minutes/${id}`), api("/api/motions")]); }
  catch (e) { $("#n-title").textContent = "No minutes yet"; $("#n-kv").replaceChildren(el("dt", { text: "Why" }), el("dd", { text: e.message })); $("#n-verify").disabled = true; return; }
  $("#n-kind").textContent = `${mn.token.symbol} / ${mn.motion.kind}${mn.demo ? " / DEMO DATA, local test ledger" : ""}`;
  $("#n-title").textContent = mn.motion.title;
  $("#n-stamp").replaceChildren(el("span", { class: mn.status === "counted" ? "stamp" : "stamp grey", text: mn.status === "counted" ? `${mn.result} / block ${mn.closing.block}` : "Not counted" }));
  const sum = ["for", "against", "abstain"].reduce((s, k) => s + BigInt(mn.totals[k]), 0n);
  $("#n-bars").replaceChildren(...["for", "against", "abstain"].map((k) => {
    const pct = sum ? Number((BigInt(mn.totals[k]) * 10000n) / sum) / 100 : 0;
    return el("div", { class: `bar ${k}` }, el("span", { text: k[0].toUpperCase() + k.slice(1) }), el("span", { class: "t" }, el("i", { style: `width:${pct}%` })), el("span", { text: `${shares(mn.totals[k])} / ${pct.toFixed(1)}%` }));
  }));
  const turnout = (Number(mn.turnoutPpm ?? Number(mn.turnoutBps) * 100) / 10000).toFixed(4) + "% of token supply";
  const kv = [["Result", mn.result], ["Turnout", `${turnout} (${shares(sum)} of ${shares(mn.supplyUI)} shares-equivalent)`], ["Closing block", mn.demo ? `${mn.closing.block} (demo ledger)` : el("a", { href: `${EXPLORER}/block/${mn.closing.block}`, rel: "noopener", text: nf(mn.closing.block) })], ["Block time", utc(mn.closing.timestamp * 1000)], ["Rule", mn.closing.rule], ["Multiplier", `${mn.multiplier} (${(Number(mn.multiplier) / 1e18).toFixed(6)})`], ["Ballots root", mn.root], ["Counter", mn.counter], ["Counted at", utc(mn.countedAt)]];
  if (mn.failure) kv.splice(1, 0, ["Failure", mn.failure]);
  $("#n-kv").replaceChildren(...kv.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { class: /root|Counter/.test(k) ? "mono" : "" }, v)]));
  $("#n-rows").replaceChildren(...mn.ballots.map((b) => el("tr", {}, el("td", { class: "m", text: short(b.wallet) }), el("td", { text: CHOICE_NAMES[b.choice] }), el("td", { class: "m", text: b.nonce }), el("td", { text: shares(b.raw) }), el("td", { text: shares(b.weight) }), el("td", { class: "small", text: b.note || (b.counted ? "counted" : "") }))));
  const blob = new Blob([JSON.stringify(mn, null, 1)], { type: "application/json" });
  Object.assign($("#n-dl"), { href: URL.createObjectURL(blob), download: `floorvote-minutes-${id}.json` });
})();
$("#n-verify").addEventListener("click", async () => {
  $("#n-verify").disabled = true;
  const r = await verifyMinutes(mn, { counter });
  renderChecks($("#n-checks"), r); say(r.ok ? "All checks passed." : "Some checks failed.");
  $("#n-verify").disabled = false;
});
