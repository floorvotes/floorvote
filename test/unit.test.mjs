// node --test test/unit.test.mjs   Rules of the count, on the local DEMO ledger (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { ballotTypedData, ballotSignatureOk, merkleRoot, merkleProof, verifyProof, leafOf, verifyMinutes, uiWeight, cleanText, parseMotion, BallotError } from "../lib/ballot.mjs";
import { createMeeting, memoryLog } from "../lib/meeting.mjs";
import { createLog } from "../lib/store.mjs";
import { createDemoLedger, demoAccount, DEMO_CLOSE_BLOCK, DEMO_POOL, DEMO_T0 } from "../lib/demo.mjs";
import { demoMeeting, playDemo, signDemoBallot, DEMO_MOTION, SANDBOX_MOTION } from "../lib/demo-cycle.mjs";
import { isPlainAccount } from "../lib/chain.mjs";

const counter = privateKeyToAccount(generatePrivateKey());
const fresh = () => demoMeeting({ counter, motion: SANDBOX_MOTION });
const ID = SANDBOX_MOTION.id;
const code = (p) => p.then(() => "accepted", (e) => e.code);

test("signature: a ballot signed by the wallet verifies; one signed by another key does not", async () => {
  const b = await signDemoBallot("ada", ID, 1, 1);
  assert.equal(await ballotSignatureOk(b), true);
  const other = await signDemoBallot("ben", ID, 1, 1);
  assert.equal(await ballotSignatureOk({ ...b, sig: other.sig }), false);
  const { meeting } = fresh();
  assert.equal(await code(meeting.castBallot({ ...b, sig: other.sig })), "signature");
  assert.equal(await code(meeting.castBallot(b)), "accepted");
});

test("tampering: changing choice, motion, wallet or nonce after signing is refused", async () => {
  const { meeting } = fresh();
  const b = await signDemoBallot("ada", ID, 1, 5);
  assert.equal(await code(meeting.castBallot({ ...b, choice: 2 })), "signature");
  assert.equal(await code(meeting.castBallot({ ...b, nonce: "6" })), "signature");
  assert.equal(await code(meeting.castBallot({ ...b, wallet: demoAccount("ben").address })), "signature");
  assert.equal(await code(meeting.castBallot({ ...b, chainId: 1 })), "chain");
  assert.equal(await code(meeting.castBallot(b)), "accepted");
});

test("replay: the same ballot or an older nonce is refused", async () => {
  const { meeting } = fresh();
  const b5 = await signDemoBallot("ada", ID, 1, 5), b3 = await signDemoBallot("ada", ID, 2, 3);
  assert.equal(await code(meeting.castBallot(b5)), "accepted");
  assert.equal(await code(meeting.castBallot(b5)), "replay");
  assert.equal(await code(meeting.castBallot(b3)), "replay");
});

test("replacement: a higher nonce replaces the wallet's ballot; one ballot per wallet", async () => {
  const { meeting } = fresh();
  await meeting.castBallot(await signDemoBallot("ben", ID, 1, 1));
  const r = await meeting.castBallot(await signDemoBallot("ben", ID, 2, 2));
  assert.equal(r.replaced, true); assert.equal(r.previousNonce, "1");
  const list = meeting.ballotsOf(ID);
  assert.equal(list.length, 1); assert.equal(list[0].choice, 2);
});

test("no tokens / contract: a wallet with no tokens is refused, a contract never counts", async () => {
  const { meeting, ledger } = fresh();
  assert.equal(await code(meeting.castBallot(await signDemoBallot("dev", ID, 1, 1))), "no-tokens");
  const r = await ledger.balancesAt("x", [DEMO_POOL], 100n);
  assert.equal(isPlainAccount(r.rows[0].code), false);
  assert.equal(isPlainAccount("0xef0100" + "ab".repeat(20)), true); // EIP-7702 delegated EOA still signs with its key
});

test("double count by transfer: tokens moved before closing count once, for the wallet holding them at the closing block", async () => {
  const { meeting, ledger } = fresh();
  const cleo = demoAccount("cleo").address, eli = demoAccount("eli").address;
  await meeting.castBallot(await signDemoBallot("cleo", ID, 1, 1));
  ledger.transfer(cleo, eli, ledger.rawAt(cleo, 1000n));
  await meeting.castBallot(await signDemoBallot("eli", ID, 1, 1));
  ledger.advanceTo(DEMO_CLOSE_BLOCK + 2n);
  const m = await meeting.close(ID);
  const byW = Object.fromEntries(m.ballots.map((b) => [b.wallet, b]));
  assert.equal(byW[cleo].weight, "0"); assert.equal(byW[cleo].counted, false);
  const E = 10n ** 18n, mult = 1_050_000_000_000_000_000n;
  assert.equal(byW[eli].weight, String(uiWeight(2000n * E, mult)));
  assert.equal(m.totals.for, String(uiWeight(2000n * E, mult))); // 2000 x 1.05, not 3200 x 1.05
  assert.equal(m.closing.block, String(DEMO_CLOSE_BLOCK));
});

test("transfer AFTER the closing block does not change the count", async () => {
  const { meeting, ledger } = fresh();
  await meeting.castBallot(await signDemoBallot("ada", ID, 1, 1));
  ledger.advanceTo(DEMO_CLOSE_BLOCK);
  ledger.transfer(demoAccount("ada").address, demoAccount("ben").address, 4000n * 10n ** 18n); // lands at block 111
  const m = await meeting.close(ID);
  assert.equal(m.ballots[0].raw, String(4000n * 10n ** 18n));
});

test("closed: ballots after the closing time are refused", async () => {
  const { meeting, ledger } = fresh();
  ledger.advanceTo(DEMO_CLOSE_BLOCK + 1n);
  assert.equal(await code(meeting.castBallot(await signDemoBallot("ada", ID, 1, 1))), "closed");
});

test("not counted: if the closing-block balances cannot be read, nothing is guessed", async () => {
  const ledger = createDemoLedger();
  const broken = { ...ledger, balancesAtWithRetry: async () => { throw new Error("missing trie node"); } };
  const meeting = createMeeting({ log: memoryLog(), reader: broken, tokens: { DEMO: { symbol: "DEMO", address: "0x00000000000000000000000000000000000De30a" } }, seed: [SANDBOX_MOTION], counter, demo: true, clock: async () => (DEMO_T0 + Number((await ledger.head()).number)) * 1000 });
  await meeting.castBallot(await signDemoBallot("ada", ID, 1, 1));
  ledger.advanceTo(DEMO_CLOSE_BLOCK + 1n);
  const m = await meeting.close(ID);
  assert.equal(m.status, "not counted"); assert.equal(m.result, "not counted");
  assert.equal(m.totals.for, "0"); assert.match(m.ballots[0].note, /could not be read/);
});

test("multiplier: weight is floor(raw x uiMultiplier / 1e18), matching the token's balanceOfUI", () => {
  // values read from the COST token on Robinhood Chain: totalSupply x uiMultiplier = totalSupplyUI
  assert.equal(uiWeight(559104208420000000000n, 1020942045028083345n), 570812993928122535276n);
  assert.equal(uiWeight(1n, 999_999_999_999_999_999n), 0n);
});

test("merkle: root is order independent, proofs verify, a changed leaf changes the root", () => {
  const rows = [1, 2, 3, 4, 5].map((i) => ({ wallet: "0x" + String(i).repeat(40), choice: 1 + (i % 3), nonce: String(i), raw: String(i * 10), weight: String(i * 11), sig: "0x" + "ab".repeat(65) }));
  const leaves = rows.map(leafOf), root = merkleRoot(leaves);
  assert.equal(merkleRoot([...leaves].reverse()), root);
  for (const l of leaves) assert.equal(verifyProof(l, merkleProof(leaves, l), root), true);
  const changed = leafOf({ ...rows[2], weight: "999" });
  assert.notEqual(merkleRoot([leaves[0], leaves[1], changed, leaves[3], leaves[4]]), root);
  assert.equal(merkleRoot([]), "0x" + "0".repeat(64));
});

test("minutes: the full demo cycle verifies from the file alone; any edit is caught", async () => {
  const d = demoMeeting({ counter });
  const m = await playDemo(d);
  assert.equal(m.demo, true);
  const v = await verifyMinutes(JSON.parse(JSON.stringify(m)));
  assert.equal(v.ok, true, JSON.stringify(v.checks));
  const edit = (f) => { const c = JSON.parse(JSON.stringify(m)); f(c); return verifyMinutes(c); };
  assert.equal((await edit((c) => (c.ballots[0].choice = c.ballots[0].choice === 1 ? 2 : 1))).checks.find((x) => x.name === "signatures").ok, false);
  assert.equal((await edit((c) => (c.ballots.find((b) => b.counted).weight = "1"))).ok, false);
  assert.equal((await edit((c) => (c.totals.for = "1"))).ok, false);
  assert.equal((await edit((c) => (c.root = "0x" + "1".repeat(64)))).ok, false);
  assert.equal((await edit((c) => (c.closing.block = "1"))).checks.find((x) => x.name === "counter signature").ok, false);
  const refusedCodes = d.meeting.refused().map((r) => r.code);
  for (const c of ["replay", "no-tokens", "signature"]) assert.ok(refusedCodes.includes(c), c);
});

test("restart: ballots survive a restart; a torn last line is dropped, earlier lines kept", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fv-")), file = path.join(dir, "b.jsonl");
  const ledger = createDemoLedger();
  const logs = [], mk = () => { logs.forEach((l) => l.open && (l.close(), (l.open = false))); const log = createLog(file); log.open = true; logs.push(log); return demoMeeting({ counter, motion: SANDBOX_MOTION, ledger, log }); };
  const a = mk();
  await a.meeting.castBallot(await signDemoBallot("ada", ID, 1, 1));
  await a.meeting.castBallot(await signDemoBallot("ben", ID, 2, 1));
  fs.appendFileSync(file, '{"t":"ballot","motion":"demo-sa'); // crash mid-write
  const b = mk();
  assert.equal(b.meeting.ballotsOf(ID).length, 2);
  assert.equal(await code(b.meeting.castBallot(await signDemoBallot("ada", ID, 1, 1))), "replay"); // nonce memory survived
  await b.meeting.castBallot(await signDemoBallot("cleo", ID, 3, 1));
  const c = mk();
  assert.equal(c.meeting.ballotsOf(ID).length, 3);
  assert.ok(fs.readFileSync(file, "utf8").split("\n").filter(Boolean).every((l) => JSON.parse(l)));
  logs.forEach((l) => l.open && l.close());
});

test("input: holder motion text is plain, length-limited and keeps markup as text", async () => {
  const tokens = { NVDA: { symbol: "NVDA", address: "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC" } };
  const base = { token: "NVDA", wallet: demoAccount("ada").address, nonce: "1", sig: "0x" + "ab".repeat(65) };
  assert.equal(cleanText("a\u0000b\u202Ec  d", 50), "abc d");
  assert.throws(() => parseMotion({ ...base, title: "x".repeat(91), text: "y".repeat(40) }, tokens), BallotError);
  assert.throws(() => parseMotion({ ...base, title: "A fair title", text: "y".repeat(601) }, tokens), BallotError);
  assert.throws(() => parseMotion({ ...base, title: "A fair\u0007 title", text: "y".repeat(40) }, tokens), /Plain text/);
  assert.throws(() => parseMotion({ ...base, token: "ZZZ", title: "A fair title", text: "y".repeat(40) }, tokens), /stock token list/);
  const ok = parseMotion({ ...base, title: "<b>Hold</b> a Q&A", text: "<script>alert(1)</script> please" }, tokens);
  assert.equal(ok.title, "<b>Hold</b> a Q&A"); // stored as text; escaped wherever it is rendered
});

test("typed data: chain id is in both the domain and the message", () => {
  const td = ballotTypedData({ motion: "m", choice: 1, wallet: demoAccount("ada").address, nonce: "1" });
  assert.equal(td.domain.chainId, 4663); assert.equal(td.message.chainId, 4663n);
});
