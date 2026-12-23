// DEMO only. A small in-memory token ledger with the same reader interface as lib/chain.mjs, signed by well-known
// local test keys (the public Anvil/Hardhat development keys). It never touches the real counts or the real chain.
import { privateKeyToAccount } from "viem/accounts";
import { getAddress } from "viem";
import { uiWeight } from "./ballot.mjs";

export const DEMO_TOKEN = Object.freeze({ symbol: "DEMO", name: "Demo stock token (local test ledger)", address: "0x00000000000000000000000000000000000De30a" });
export const DEMO_MULTIPLIER = 1_050_000_000_000_000_000n; // 1.05: as if a dividend was reinvested once
// Public development keys printed by every Anvil/Hardhat install. Never hold real funds with them.
export const DEMO_KEYS = Object.freeze({
  ada: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  ben: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  cleo: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  dev: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b66a6a3d4d7f68b8b2f8b2a7",
  eli: "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
});
export const demoAccount = (name) => privateKeyToAccount(DEMO_KEYS[name]);
export const DEMO_POOL = "0x0000000000000000000000000000000000009001"; // a pool contract: holds tokens, cannot sign
const E = 10n ** 18n;
export const DEMO_T0 = 1_797_000_000; // demo block 0 timestamp; one block per second
export const DEMO_CLOSE_BLOCK = 110n;

export function demoGenesis() {
  const a = (n) => demoAccount(n).address;
  return [
    { block: 1n, from: null, to: a("ada"), amount: 4000n * E },
    { block: 1n, from: null, to: a("ben"), amount: 2500n * E },
    { block: 1n, from: null, to: a("cleo"), amount: 1200n * E },
    { block: 1n, from: null, to: a("eli"), amount: 800n * E },
    { block: 1n, from: null, to: getAddress(DEMO_POOL), amount: 50_000n * E },
  ];
}

export function createDemoLedger({ transfers = demoGenesis(), head = 100n } = {}) {
  const tx = transfers.map((t) => ({ ...t, block: BigInt(t.block), amount: BigInt(t.amount) }));
  let headBlock = BigInt(head);
  const contracts = new Set([getAddress(DEMO_POOL)]);
  const blockOf = (n) => ({ number: BigInt(n), timestamp: DEMO_T0 + Number(n), hash: "0x" + BigInt(n).toString(16).padStart(64, "0") });
  function rawAt(w, blk) {
    const addr = getAddress(w); let bal = 0n;
    for (const t of tx) { if (t.block > blk) continue; if (t.to === addr) bal += t.amount; if (t.from === addr) bal -= t.amount; }
    return bal;
  }
  const supplyAt = (blk) => tx.filter((t) => t.from === null && t.block <= blk).reduce((s, t) => s + t.amount, 0n);
  async function balancesAt(token, wallets, blockNumber) {
    const blk = BigInt(blockNumber);
    if (blk > headBlock) throw new Error("block not reached yet");
    const rows = wallets.map((w) => { const raw = rawAt(w, blk); return { wallet: getAddress(w), raw, ui: uiWeight(raw, DEMO_MULTIPLIER), code: contracts.has(getAddress(w)) ? "0x60806040" : "0x" }; });
    const supply = supplyAt(blk);
    return { multiplier: DEMO_MULTIPLIER, supply, supplyUI: uiWeight(supply, DEMO_MULTIPLIER), rows };
  }
  return {
    kind: "demo",
    transfers: tx,
    async head() { return blockOf(headBlock); },
    async block(n) { return blockOf(n); },
    async firstBlockAtOrAfter(ts) { const n = BigInt(Math.max(0, ts - DEMO_T0)); return n <= headBlock ? blockOf(n) : null; },
    balancesAt,
    balancesAtWithRetry: balancesAt,
    async balanceNow(token, wallet) { const r = await balancesAt(token, [wallet], headBlock); return { block: headBlock, ...r, row: r.rows[0] }; },
    /** Move demo tokens at the next block. Refuses to overdraw. */
    transfer(from, to, amount) {
      const f = getAddress(from), t = getAddress(to), amt = BigInt(amount);
      if (rawAt(f, headBlock) < amt) throw new Error("not enough demo tokens");
      headBlock += 1n; tx.push({ block: headBlock, from: f, to: t, amount: amt });
      return blockOf(headBlock);
    },
    advanceTo(n) { if (BigInt(n) > headBlock) headBlock = BigInt(n); return blockOf(headBlock); },
    rawAt,
  };
}
export const demoCloseAt = () => new Date((DEMO_T0 + Number(DEMO_CLOSE_BLOCK)) * 1000).toISOString();
