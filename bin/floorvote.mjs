#!/usr/bin/env node
// floorvote CLI (unpublished). Commands:
//   floorvote motions [--api URL]                         list motions from a Floorvote server
//   floorvote verify <minutes.json> [--counter 0x...]     re-check signatures, weights, totals and root offline
//   floorvote ballot --dry --motion ID --choice for|against|abstain [--nonce N]
//                                                         build and sign a ballot with FLOORVOTE_KEY (or a throwaway key)
//                                                         and print it. --dry never sends anything.
import fs from "node:fs";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { verifyMinutes, ballotTypedData, ballotSignatureOk, CHOICES } from "../lib/ballot.mjs";

const argv = process.argv.slice(2), cmd = argv[0];
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i < 0 ? null : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; };
const API = flag("api") || process.env.FLOORVOTE_API || "http://127.0.0.1:5710";
const out = (s = "") => process.stdout.write(s + "\n");
const shares = (raw) => (Number(BigInt(raw) / 10n ** 12n) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 4 });

async function motions() {
  let j;
  try { j = await (await fetch(`${API}/api/motions`)).json(); } catch { out(`Could not reach ${API}. Start the server with npm start, or pass --api.`); process.exit(2); }
  const row = (m) => `${m.status.padEnd(12)} ${m.token.padEnd(6)} ${String(m.ballots).padStart(4)} ballots  closes ${m.closeAt.slice(0, 16).replace("T", " ")} UTC  ${m.id}\n${" ".repeat(13)}${m.title}${m.realVote ? `\n${" ".repeat(13)}real vote: ${m.realVote.summary}` : ""}`;
  out("REAL MOTIONS (Robinhood Chain, non-binding)"); j.real.forEach((m) => out(row(m)));
  out("\nDEMO (local test ledger, not real)"); j.demo.forEach((m) => out(row(m)));
}

async function verify(file) {
  if (!file) { out("usage: floorvote verify <minutes.json> [--counter 0x...]"); process.exit(64); }
  let m;
  try { m = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { out(`Cannot read ${file}: ${e.message}`); process.exit(2); }
  const counter = typeof flag("counter") === "string" ? flag("counter") : undefined;
  const r = await verifyMinutes(m, { counter });
  out(`${m.demo ? "DEMO " : ""}minutes for ${m.motion?.id}: ${m.status}, closing block ${m.closing?.block}`);
  for (const c of r.checks) out(`${c.ok ? "  ok  " : "  FAIL"}  ${c.name.padEnd(22)} ${c.detail}`);
  if (m.status === "counted") out(`\n  for ${shares(m.totals.for)}  against ${shares(m.totals.against)}  abstain ${shares(m.totals.abstain)}  (shares-equivalent, multiplier ${m.multiplier})`);
  if (!counter) out("\n  tip: pass --counter <address from /status> to also pin who signed the minutes");
  out(r.ok ? "\nVERIFIED" : "\nNOT VERIFIED");
  process.exit(r.ok ? 0 : 1);
}

async function ballot() {
  const motion = flag("motion"), choice = flag("choice");
  if (!flag("dry")) { out("Only --dry is supported here: it prints a signed ballot and sends nothing. Post it yourself if you mean to."); process.exit(64); }
  if (typeof motion !== "string" || !CHOICES[choice]) { out("usage: floorvote ballot --dry --motion ID --choice for|against|abstain [--nonce N]"); process.exit(64); }
  const key = process.env.FLOORVOTE_KEY;
  if (key && !/^0x[0-9a-fA-F]{64}$/.test(key)) { out("FLOORVOTE_KEY must be a 0x-prefixed 32-byte hex key."); process.exit(64); }
  const acc = privateKeyToAccount(key || generatePrivateKey());
  const b = { motion, choice: CHOICES[choice], wallet: acc.address, nonce: String(flag("nonce") || Date.now()) };
  const sig = await acc.signTypedData(ballotTypedData(b));
  const signed = { ...b, sig };
  out(JSON.stringify(signed, null, 2));
  out(`\n# signed by ${acc.address}${key ? "" : " (throwaway key: holds no tokens, the server would refuse it)"}; signature check: ${(await ballotSignatureOk(signed)) ? "ok" : "FAIL"}`);
  out(`# dry run: nothing sent. To send: curl -X POST ${API}/api/ballot -H 'content-type: application/json' -d @ballot.json`);
}

const run = { motions, verify: () => verify(argv[1]), ballot }[cmd];
if (!run) { out("floorvote motions | verify <minutes.json> | ballot --dry --motion ID --choice for|against|abstain"); process.exit(cmd ? 64 : 0); }
await run();
