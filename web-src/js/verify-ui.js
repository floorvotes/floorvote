import { el } from "./common.js";
/** Draws the list of checks from verifyMinutes(). */
export function renderChecks(ul, r) {
  ul.replaceChildren(...r.checks.map((c) => el("li", {}, el("span", { class: c.ok ? "ok" : "bad", "aria-label": c.ok ? "passed" : "failed", text: c.ok ? "ok" : "no" }), el("span", { text: c.name }), el("span", { class: "d", text: c.detail }))));
}
