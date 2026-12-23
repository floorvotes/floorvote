import { $, el, api, boot, short, utc } from "./common.js";
boot();
const pw = () => $("#pw").value;
(async () => { try { const l = await api("/api/links"); $("#ca").value = l.ca; $("#x").value = l.x; $("#gh").value = l.github; $("#chart").value = l.chart; } catch {} })();
$("#links").addEventListener("submit", async (e) => {
  e.preventDefault(); $("#l-err").hidden = $("#l-ok").hidden = true;
  try { await api("/api/links", { password: pw(), ca: $("#ca").value, x: $("#x").value, github: $("#gh").value, chart: $("#chart").value }); $("#l-ok").textContent = "Saved. Reload any page to see it."; $("#l-ok").hidden = false; }
  catch (x) { $("#l-err").textContent = x.message; $("#l-err").hidden = false; }
});
const inWeeks = (n) => new Date(Date.now() + n * 7 * 86400e3).toISOString().slice(0, 16);
async function load() {
  $("#p-err").hidden = true;
  try {
    const { pending } = await api("/api/admin/pending", { password: pw() });
    $("#pending").replaceChildren(...(pending.length ? pending.map((p) => {
      const when = el("input", { type: "datetime-local", value: inWeeks(2), "aria-label": "Closing time, UTC" });
      const act = (decision) => async () => {
        try { await api("/api/admin/review", { password: pw(), id: p.id, decision, closeAt: when.value + ":00Z" }); load(); }
        catch (x) { $("#p-err").textContent = x.message; $("#p-err").hidden = false; }
      };
      return el("div", { class: "rule", style: "padding:14px 0" },
        el("p", { class: "lbl", text: `${p.token} / ${short(p.wallet)} / ${utc(p.at)}` }), el("h3", { text: p.title, style: "margin:6px 0 8px" }), el("p", { class: "small", text: p.text }),
        el("p", { class: "mono", text: "Closing (UTC)" }), when,
        el("p", { style: "display:flex;gap:10px;margin-top:10px" }, el("button", { class: "btn", type: "button", onclick: act("approved") }, "Approve"), el("button", { class: "btn ghost", type: "button", onclick: act("rejected") }, "Reject")));
    }) : [el("p", { class: "small", text: "Nothing pending." })]));
  } catch (x) { $("#p-err").textContent = x.message; $("#p-err").hidden = false; }
}
$("#load").addEventListener("click", load);
