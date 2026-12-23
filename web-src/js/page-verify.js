import { $, el, api, boot, shares, short, say } from "./common.js";
import { renderChecks } from "./verify-ui.js";
import { verifyMinutes } from "../../lib/ballot.mjs";
boot();
async function run(m, label) {
  $("#v-title").textContent = label;
  const { counter } = await api("/api/motions").catch(() => ({}));
  const r = await verifyMinutes(m, { counter });
  renderChecks($("#v-checks"), r);
  $("#v-rows").replaceChildren(...r.rows.map((x) => el("tr", {}, el("td", { class: "m", text: short(x.wallet) }), el("td", { text: x.choice }), el("td", { text: shares(x.weight) }), el("td", { class: x.sigOk ? "" : "err", text: x.sigOk ? "matches" : "does not match" }), el("td", { class: x.weightOk ? "" : "err", text: x.weightOk ? "matches" : "does not match" }))));
  say(r.ok ? "All checks passed." : "Some checks failed.");
}
const q = new URLSearchParams(location.search).get("id");
if (q) $("#mid").value = q;
$("#load").addEventListener("click", async () => {
  const id = $("#mid").value.trim();
  try { await run(await api(`/api/minutes/${encodeURIComponent(id)}`), `Minutes for ${id}`); }
  catch (e) { renderChecks($("#v-checks"), { checks: [{ name: "load", ok: false, detail: e.message }] }); $("#v-rows").replaceChildren(); }
});
const drop = $("#v-drop"), readFile = async (f) => { try { await run(JSON.parse(await f.text()), `Your file: ${f.name}`); } catch { renderChecks($("#v-checks"), { checks: [{ name: "file", ok: false, detail: "That file is not JSON." }] }); } };
$("#v-file").addEventListener("change", (e) => e.target.files[0] && readFile(e.target.files[0]));
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0]); });
if (q) $("#load").click();
