import { $, el, api, boot, shares, short, utc, day, statusWord, EXPLORER } from "./common.js";
import { connect, signTyped, declined } from "./wallet.js";
import { ballotTypedData, CHOICES } from "../../lib/ballot.mjs";
boot();
const id = location.pathname.split("/").pop();

function bars(t, note) {
  const sum = ["for", "against", "abstain"].reduce((s, k) => s + BigInt(t[k]), 0n);
  $("#m-bars").replaceChildren(...["for", "against", "abstain"].map((k) => {
    const pct = sum ? Number((BigInt(t[k]) * 10000n) / sum) / 100 : 0;
    return el("div", { class: `bar ${k}` }, el("span", { text: k[0].toUpperCase() + k.slice(1) }), el("span", { class: "t" }, el("i", { style: `width:${pct}%` })), el("span", { text: `${shares(t[k])} / ${pct.toFixed(1)}%` }));
  }));
  $("#m-tally-note").textContent = note;
}
async function load() {
  let d;
  try { d = await api(`/api/motion/${id}`); } catch (e) { $("#m-title").textContent = "Unknown motion"; $("#m-text").textContent = e.message; $("#cast").hidden = true; return; }
  const m = d.motion;
  $("#m-kind").textContent = `${m.token} / ${m.company} / ${m.kind}${d.demo ? " / DEMO DATA" : ""}`;
  $("#m-title").textContent = m.title; $("#m-text").textContent = m.text;
  $("#m-stamp").replaceChildren(el("span", { class: d.status === "closed" ? "stamp" : "stamp grey", text: statusWord(d.status) }));
  $("#m-close").textContent = `${d.status === "open" ? "Closes" : "Closed"} ${utc(m.closeAt)}. The closing block is the first block at or after that time.`;
  if (m.realVote) {
    $("#m-real").textContent = m.realVote.summary + (m.realVote.for ? ` For ${Number(m.realVote.for).toLocaleString("en-US")}, against ${Number(m.realVote.against).toLocaleString("en-US")}, abstain ${Number(m.realVote.abstain).toLocaleString("en-US")} (shares, from the filing).` : "");
    $("#m-src").replaceChildren(...m.sources.map((s) => el("li", {}, el("a", { href: s.url, rel: "noopener", text: s.label }))));
  } else $("#m-real").textContent = d.demo ? "None: this is a demo motion on a local test ledger." : `None: a holder motion, proposed by ${short(m.proposer)}. It is not on the company's ballot.`;
  if (d.minutes) {
    const mn = await api(`/api/minutes/${id}`);
    $("#m-tally-h").textContent = d.demo ? "Holders' count (demo)" : "Holders' count";
    bars(mn.totals, `${mn.status === "counted" ? "Counted" : "Not counted"} at block ${mn.closing.block}. Turnout ${(Number(mn.turnoutPpm ?? Number(mn.turnoutBps) * 100) / 10000).toFixed(4)}% of token supply.`);
    $("#m-tally-note").append(" ", el("a", { href: `/minutes/${id}`, text: "Read the signed minutes" }));
  } else if (d.provisional) bars(d.provisional.totals, `Provisional, at block ${d.provisional.block}: balances move until closing, and only the closing block counts.`);
  else bars({ for: "0", against: "0", abstain: "0" }, "No ballots yet.");
  $("#m-ballots").replaceChildren(...(d.ballots.length ? d.ballots.map((b) => el("tr", {}, el("td", { class: "m" }, el("a", { href: `${EXPLORER}/address/${b.wallet}`, rel: "noopener", text: short(b.wallet) })), el("td", { text: b.choice }), el("td", { class: "m", text: b.nonce }), el("td", { class: "m", text: utc(b.at) }))) : [el("tr", {}, el("td", { colspan: "4", text: "0 ballots so far. The first one could be yours." }))]));
  $("#m-kv").replaceChildren(el("dt", { text: "Motion id" }), el("dd", { class: "mono", text: m.id }), el("dt", { text: "Token" }), el("dd", { text: m.token }), el("dt", { text: "Meeting" }), el("dd", { text: m.meeting ? (m.meeting.length > 7 ? day(m.meeting) : m.meeting) : "n/a" }));
  if (d.status !== "open" || d.demo) {
    $("#go").disabled = true; $("#cast").querySelectorAll("input").forEach((i) => (i.disabled = true));
    $("#err").hidden = false; $("#err").textContent = d.demo ? "Demo motion: ballots came from public test keys. Try the refusals on the home page instead." : "This motion is closed.";
  }
}
load();

$("#go").addEventListener("click", async () => {
  const err = $("#err"), ok = $("#ok"); err.hidden = ok.hidden = true;
  const c = document.querySelector('input[name="c"]:checked');
  if (!c) { err.textContent = "Pick for, against or abstain first."; err.hidden = false; return; }
  try {
    $("#go").disabled = true;
    const wallet = await connect();
    const b = { motion: id, choice: CHOICES[c.value], wallet, nonce: String(Date.now()) };
    const sig = await signTyped(wallet, ballotTypedData(b));
    const r = await api("/api/ballot", { ...b, sig });
    ok.textContent = `${r.replaced ? "Replaced your earlier ballot" : "Ballot received"}. Provisional weight ${shares(r.provisional.weight)} at block ${r.provisional.block}; the count uses the closing block.`;
    ok.hidden = false; load();
  } catch (x) { err.textContent = declined(x) ? "You declined in the wallet. Nothing was sent." : x.message; err.hidden = false; }
  finally { $("#go").disabled = false; }
});
