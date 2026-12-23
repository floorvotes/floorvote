import { $, el, api, boot, nf, utc, shares, statusWord } from "./common.js";
boot();
async function load() {
  let s;
  try { s = await api("/api/status"); } catch (e) { $("#s-time").textContent = e.message; return; }
  $("#s-time").textContent = `Read ${utc(s.time)}.`;
  const kv = [
    ["Chain", s.chain ? `Robinhood Chain 4663, block ${nf(s.chain.block)}, ${s.chain.lagSec}s behind this server's clock` : `Not answering: ${s.chainError}`],
    ["RPCs", s.rpcs.join(", ")],
    ["Counter", s.counter],
    ["Watcher", s.watcher.lastRun ? `last run ${utc(s.watcher.lastRun)}${s.watcher.lastError ? `, last error: ${s.watcher.lastError}` : ""}` : "not run yet"],
    ["Ballot log", `${s.log.file}, ${nf(s.log.events)} events, ${s.log.tornLinesDropped} torn lines dropped at start`],
    ["Sandboxes", `${s.sandboxes} demo copies in memory`],
  ];
  $("#s-kv").replaceChildren(...kv.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { class: k === "Counter" ? "mono" : "", text: v })]));
  $("#s-motions").replaceChildren(...[...s.motions, ...s.demo].map((m) => el("tr", {}, el("td", {}, el("a", { href: `/motion/${m.id}`, text: m.id })), el("td", { text: m.token }), el("td", { text: statusWord(m.status) + (m.demo ? " (demo)" : "") }), el("td", { text: String(m.ballots) }), el("td", { class: "m", text: utc(m.closeAt) }))));
  const syms = [...new Set(s.motions.map((m) => m.token))];
  const rows = await Promise.all(syms.map((t) => api(`/api/token/${t}`).catch(() => null)));
  $("#s-tokens").replaceChildren(...rows.filter(Boolean).map((t) => el("tr", {}, el("td", { text: t.symbol }), el("td", { text: shares(t.supplyUI) }), el("td", { class: "m", text: (Number(t.multiplier) / 1e18).toFixed(9) }), el("td", { class: "m", text: nf(t.block) }))));
}
load(); setInterval(() => !document.hidden && load(), 30_000);
