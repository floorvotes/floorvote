// node test/wallet.e2e.mjs   Browser path of a ballot with an injected EIP-1193 test wallet (needs npm start and Chrome).
// The test key holds no tokens, so the real server must refuse it and save nothing.
import { chromium } from "playwright-core";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const BASE = process.env.BASE || "http://127.0.0.1:5710";
const pk = generatePrivateKey(), acc = privateKeyToAccount(pk);
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const p = await b.newPage();
const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.exposeFunction("__sign", async (json) => acc.signTypedData((({ domain, types, primaryType, message }) => { const t = { ...types }; delete t.EIP712Domain; return { domain, types: t, primaryType, message }; })(JSON.parse(json))));
await p.addInitScript((addr) => {
  window.ethereum = { request: async ({ method, params }) => {
    if (method === "eth_requestAccounts" || method === "eth_accounts") return [addr];
    if (method === "eth_chainId") return "0x1237";
    if (method === "eth_signTypedData_v4") return window.__sign(params[1]);
    throw Object.assign(new Error("unsupported " + method), { code: 4200 });
  }, on() {} };
}, acc.address);
await p.goto(BASE + "/motion/msft-2026-chair-ceo");
await p.click('label:has-text("Against")');
await p.click("#go");
await p.waitForSelector("#err:not([hidden]), #ok:not([hidden])", { timeout: 20000 });
const err = await p.textContent("#err"), ok = await p.isVisible("#ok");
const d = await (await fetch(BASE + "/api/motion/msft-2026-chair-ceo")).json();
console.log("wallet", acc.address, "| message:", err.trim(), "| accepted:", ok, "| ballots stored:", d.ballots.length, "| page errors:", errs.length);
await b.close();
process.exit(!ok && /holds no MSFT/.test(err) && d.ballots.every((x) => x.wallet !== acc.address) && !errs.length ? 0 : 1);
