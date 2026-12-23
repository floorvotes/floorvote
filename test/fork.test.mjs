// node --test test/fork.test.mjs   LOCAL FORK of Robinhood Chain (anvil). Real NVDA token code and multiplier; the
// transfers happen only inside the local fork and are never sent to the live chain. Anvil is stopped by PID at the end.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createTestClient, createWalletClient, http, parseAbi, publicActions } from "viem";
import { createChainReader, tokenAbi } from "../lib/chain.mjs";
import { createMeeting, memoryLog } from "../lib/meeting.mjs";
import { verifyMinutes, uiWeight } from "../lib/ballot.mjs";
import { demoAccount } from "../lib/demo.mjs";
import { signDemoBallot } from "../lib/demo-cycle.mjs";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";

const PORT = 8547, URL = `http://127.0.0.1:${PORT}`, FORK = process.env.FORK_RPC || "https://rpc.mainnet.chain.robinhood.com";
const NVDA = "0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC";
const HOLDER = "0x51c72848c68a965f66fa7a88855f9f7784502a7f"; // a contract holding NVDA tokens on mainnet (read 2026-12-22 UTC)
let anvil;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
before(async () => {
  anvil = spawn("anvil", ["--fork-url", FORK, "--port", String(PORT), "--silent"], { stdio: "ignore" });
  for (let i = 0; i < 60; i++) { try { await fetch(URL, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' }); return; } catch { await sleep(500); } }
  throw new Error("anvil did not start");
});
after(() => { if (anvil?.pid) process.kill(anvil.pid); });

test("local fork: tokens moved before closing count once, at the real multiplier", { timeout: 120_000 }, async () => {
  const t = createTestClient({ mode: "anvil", transport: http(URL) }).extend(publicActions);
  const ada = demoAccount("ada"), ben = demoAccount("ben");
  const erc20 = parseAbi(["function transfer(address,uint256) returns (bool)"]);
  const ten = 10n * 10n ** 18n;
  for (const a of [HOLDER, ada.address]) await t.setBalance({ address: a, value: 10n ** 18n });
  await t.impersonateAccount({ address: HOLDER });
  const w = createWalletClient({ transport: http(URL) });
  await t.waitForTransactionReceipt({ hash: await w.writeContract({ account: HOLDER, chain: null, address: NVDA, abi: erc20, functionName: "transfer", args: [ada.address, ten] }) });

  const reader = createChainReader({ rpcs: [URL], headTtl: 0 });
  const head = await t.getBlock();
  const motion = { id: "fork-nvda", token: "NVDA", company: "NVIDIA", kind: "fork test", title: "fork", text: "fork", closeAt: new Date((Number(head.timestamp) + 30) * 1000).toISOString() };
  let clockTs = Number(head.timestamp);
  const meeting = createMeeting({ log: memoryLog(), reader, tokens: { NVDA: { symbol: "NVDA", address: NVDA } }, seed: [motion], counter: privateKeyToAccount(generatePrivateKey()), clock: async () => clockTs * 1000 });

  assert.equal((await meeting.castBallot(await signDemoBallot("ada", "fork-nvda", 1, 1))).accepted, true);
  // ada moves the tokens to ben, then ben votes too
  await t.waitForTransactionReceipt({ hash: await createWalletClient({ account: ada, transport: http(URL) }).writeContract({ chain: null, address: NVDA, abi: erc20, functionName: "transfer", args: [ben.address, ten] }) });
  assert.equal((await meeting.castBallot(await signDemoBallot("ben", "fork-nvda", 1, 1))).accepted, true);
  // a contract (the holder) cannot sign; a made-up signature in its name is refused
  await assert.rejects(meeting.castBallot({ motion: "fork-nvda", choice: 1, wallet: HOLDER, nonce: "1", sig: "0x" + "ab".repeat(65) }), (e) => e.code === "signature");

  await t.increaseTime({ seconds: 40 }); await t.mine({ blocks: 1 });
  clockTs = Number((await t.getBlock()).timestamp);
  const m = await meeting.close("fork-nvda");
  assert.equal(m.status, "counted");
  const blk = BigInt(m.closing.block);
  const [mult, uiBen] = await Promise.all([t.readContract({ address: NVDA, abi: tokenAbi, functionName: "uiMultiplier", blockNumber: blk }), t.readContract({ address: NVDA, abi: tokenAbi, functionName: "balanceOfUI", args: [ben.address], blockNumber: blk })]);
  const byW = Object.fromEntries(m.ballots.map((b) => [b.wallet, b]));
  assert.equal(byW[ada.address].weight, "0");
  assert.equal(byW[ben.address].weight, String(uiWeight(ten, mult)));
  assert.equal(byW[ben.address].weight, String(uiBen), "matches the token's own balanceOfUI");
  assert.ok(mult > 10n ** 18n, "NVDA multiplier above 1 (dividends reinvested)");
  assert.equal(m.totals.for, String(uiBen));
  assert.equal((await verifyMinutes(m)).ok, true);
  console.log(`local fork: closing block ${m.closing.block}, multiplier ${mult}, ben weight ${byW[ben.address].weight}, ada 0, turnout ${m.turnoutBps} bps`);
});
