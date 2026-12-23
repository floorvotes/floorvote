import { $, el, api, boot, motionRow } from "./common.js";
import { connect, signTyped, declined } from "./wallet.js";
import { motionTypedData, cleanText } from "../../lib/ballot.mjs";
boot();

(async () => {
  try {
    const j = await api("/api/motions");
    $("#real").replaceChildren(...(j.real.length ? j.real.map((m) => motionRow(m)) : [el("p", { class: "empty", text: "No motions yet." })]));
    $("#demo").replaceChildren(...j.demo.map((m) => motionRow(m)));
  } catch (e) { $("#real").replaceChildren(el("p", { class: "empty", text: e.message })); }
  try {
    const t = await api("/api/tokens");
    $("#p-token").replaceChildren(...t.tokens.sort((a, b) => a.symbol.localeCompare(b.symbol)).map((x) => el("option", { value: x.symbol, text: `${x.symbol} / ${x.name.replace(" • Robinhood Token", "")}` })));
  } catch {}
})();

for (const [id, max] of [["title", 90], ["text", 600]]) $("#p-" + id).addEventListener("input", (e) => ($("#c-" + id).textContent = `${e.target.value.length} / ${max}`));
$("#pform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#p-err"), ok = $("#p-ok"); err.hidden = ok.hidden = true;
  const title = cleanText($("#p-title").value, 90), text = cleanText($("#p-text").value, 600), token = $("#p-token").value;
  if (title.length < 8 || text.length < 20) { err.textContent = "A title of at least 8 characters and a text of at least 20, please."; err.hidden = false; return; }
  $("#p-title").value = title; $("#p-text").value = text;
  try {
    $("#p-go").disabled = true;
    const wallet = await connect();
    const m = { token, title, text, wallet, nonce: String(Date.now()) };
    const sig = await signTyped(wallet, motionTypedData(m));
    const r = await api("/api/proposals", { ...m, sig });
    ok.textContent = `Received as ${r.id}. ${r.note}`; ok.hidden = false;
  } catch (x) { err.textContent = declined(x) ? "You declined in the wallet. Nothing was sent." : x.message; err.hidden = false; }
  finally { $("#p-go").disabled = false; }
});
