// Reads from Robinhood Chain. Only eth_call / getBlock / getCode: no key, no transaction.
// Balances are read pinned to one block number. Public RPCs keep recent state only (no archive), so the tally reads
// right after the closing block lands and retries over every RPC before it gives up and says "not counted".
import { createPublicClient, http, fallback, parseAbi, getAddress } from "viem";

export const RPCS = (process.env.RPC_URLS || "https://rpc.mainnet.chain.robinhood.com,https://robinhood-rpc.publicnode.com").split(",").map((s) => s.trim()).filter(Boolean);
export const EXPLORER = "https://robin.etherscan.io";
export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
export const tokenAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function balanceOfUI(address) view returns (uint256)",
  "function uiMultiplier() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function totalSupplyUI() view returns (uint256)",
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// EIP-7702: an EOA that delegated its code still signs with its own key, so it counts. Anything else with code does not.
export const isPlainAccount = (code) => !code || code === "0x" || /^0xef0100[0-9a-f]{40}$/i.test(code);

export function createChainReader({ rpcs = RPCS, client, headTtl = 2000 } = {}) {
  const c = client || createPublicClient({ transport: fallback(rpcs.map((u) => http(u, { timeout: 12_000, retryCount: 1, fetchOptions: { headers: { "user-agent": "floorvote/0.1" } } })), { rank: false }) });
  const headCache = { at: 0, v: null };
  async function head() {
    if (Date.now() - headCache.at < headTtl && headCache.v) return headCache.v;
    const b = await c.getBlock({ blockTag: "latest" });
    return (headCache.v = { number: b.number, timestamp: Number(b.timestamp), hash: b.hash }), (headCache.at = Date.now()), headCache.v;
  }
  async function block(n) { const b = await c.getBlock({ blockNumber: BigInt(n) }); return { number: b.number, timestamp: Number(b.timestamp), hash: b.hash }; }
  /** First block whose timestamp is >= ts. Headers stay available on full nodes, so this works on old blocks too. */
  async function firstBlockAtOrAfter(ts) {
    const h = await head();
    if (h.timestamp < ts) return null;
    let hi = h.number, lo = hi - 1n, step = 1n;
    while (lo > 0n && (await block(lo)).timestamp >= ts) { hi = lo; step *= 2n; lo = hi - step > 0n ? hi - step : 0n; }
    while (hi - lo > 1n) { const mid = (lo + hi) / 2n; if ((await block(mid)).timestamp >= ts) hi = mid; else lo = mid; }
    return block(hi);
  }
  /** Raw balance, multiplier and code of each wallet at exactly `blockNumber`. Throws if the node no longer has that state. */
  async function balancesAt(token, wallets, blockNumber) {
    const blk = BigInt(blockNumber), address = getAddress(token);
    const calls = [{ address, abi: tokenAbi, functionName: "uiMultiplier" }, { address, abi: tokenAbi, functionName: "totalSupplyUI" }, { address, abi: tokenAbi, functionName: "totalSupply" }];
    for (const w of wallets) calls.push({ address, abi: tokenAbi, functionName: "balanceOf", args: [w] }, { address, abi: tokenAbi, functionName: "balanceOfUI", args: [w] });
    const out = await c.multicall({ contracts: calls, blockNumber: blk, allowFailure: false, multicallAddress: MULTICALL3, batchSize: 4096 });
    const codes = await Promise.all(wallets.map((w) => c.getCode({ address: w, blockNumber: blk }).then((x) => x || "0x")));
    const [multiplier, supplyUI, supply] = out;
    const rows = wallets.map((w, i) => ({ wallet: getAddress(w), raw: out[3 + 2 * i], ui: out[4 + 2 * i], code: codes[i] }));
    return { multiplier, supplyUI, supply, rows };
  }
  async function balancesAtWithRetry(token, wallets, blockNumber, tries = 4) {
    let last;
    for (let i = 0; i < tries; i++) {
      try { return await balancesAt(token, wallets, blockNumber); } catch (e) { last = e; await sleep(800 * (i + 1)); }
    }
    throw last;
  }
  async function balanceNow(token, wallet) {
    const h = await head();
    const r = await balancesAt(token, [wallet], h.number);
    return { block: h.number, ...r, row: r.rows[0] };
  }
  return { kind: "chain", client: c, head, block, firstBlockAtOrAfter, balancesAt, balancesAtWithRetry, balanceNow };
}
