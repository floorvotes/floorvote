// The meeting rules. One instance per ledger: the real one (Robinhood Chain) and the demo one never share a log.
import { getAddress } from "viem";
import { parseBallot, ballotSignatureOk, parseMotion, motionSignatureOk, BallotError, CHOICE_NAMES, uiWeight, leafOf, merkleRoot, minutesStatement } from "./ballot.mjs";
import { isPlainAccount } from "./chain.mjs";

export const NOTICE = "Non-binding. A public record kept by token holders. Not sent to the company, not a proxy vote, not legal advice.";
const DAY = 86_400_000;

/** In-memory log with the same interface as lib/store.mjs createLog (used by sandboxes and tests). */
export const memoryLog = (events = []) => ({ events: [...events], append(ev) { this.events.push(ev); return ev; } });

export function createMeeting({ log, reader, tokens, seed = [], counter, clock = async () => Date.now(), demo = false, onMinutes = () => {} }) {
  const ballots = new Map(); // motionId -> Map(walletLower -> ballot)
  const proposals = new Map(); // id -> proposal
  const closed = new Map(); // motionId -> minutes
  const refused = []; // recent refusals, kept in memory (and in the log for the demo)
  const motions = new Map();
  for (const m of seed) motions.set(m.id, { ...m, origin: "seed", approved: true });

  function apply(ev) {
    if (ev.t === "ballot") {
      if (!ballots.has(ev.motion)) ballots.set(ev.motion, new Map());
      ballots.get(ev.motion).set(ev.wallet.toLowerCase(), ev);
    } else if (ev.t === "proposal") {
      proposals.set(ev.id, { ...ev, status: "pending" });
    } else if (ev.t === "review") {
      const p = proposals.get(ev.id); if (!p) return;
      p.status = ev.decision; p.reviewedAt = ev.at;
      if (ev.decision === "approved") motions.set(p.id, { id: p.id, token: p.token, company: tokens[p.token]?.name || p.token, kind: "Holder motion", title: p.title, text: p.text, proposer: p.wallet, origin: "holder", approved: true, closeAt: ev.closeAt, realVote: null, sources: [] });
    } else if (ev.t === "closed") {
      closed.set(ev.motion, ev.minutes);
    } else if (ev.t === "refused") {
      refused.push(ev); if (refused.length > 200) refused.shift();
    }
  }
  for (const ev of log.events) apply(ev);
  const record = (ev) => (apply(ev), log.append(ev));
  const refuse = (code, message, extra = {}) => {
    if (demo) record({ t: "refused", code, message, at: new Date(nowMs).toISOString(), ...extra });
    throw new BallotError(code, message);
  };
  let nowMs = 0;

  const tokenOf = (m) => (m.token === "DEMO" ? tokens.DEMO : tokens[m.token]);
  const isOpen = (m, now) => now < Date.parse(m.closeAt) && !closed.has(m.id);

  async function castBallot(input) {
    nowMs = await clock();
    const b = parseBallot(input);
    const m = motions.get(b.motion);
    if (!m) throw new BallotError("motion", "Unknown motion.", 404);
    if (!isOpen(m, nowMs)) refuse("closed", "This motion is closed. Ballots after the closing time are not taken.", { wallet: b.wallet });
    if (!(await ballotSignatureOk(b))) refuse("signature", "The signature does not match this ballot. If any field was changed after signing, sign again.", { wallet: b.wallet });
    const prev = ballots.get(b.motion)?.get(b.wallet.toLowerCase());
    if (prev && BigInt(b.nonce) <= BigInt(prev.nonce)) refuse("replay", `Nonce ${b.nonce} is not higher than this wallet's last ballot (${prev.nonce}). An old ballot cannot be sent again.`, { wallet: b.wallet });
    const tok = tokenOf(m);
    let now;
    try { now = await reader.balanceNow(tok.address, b.wallet); } catch { throw new BallotError("chain", "The chain did not answer, so the ballot was not taken. Nothing was saved. Try again.", 502); }
    if (!isPlainAccount(now.row.code)) refuse("contract", "This address is a contract. Contracts cannot sign ballots, so they never count.", { wallet: b.wallet });
    if (now.row.raw === 0n) refuse("no-tokens", `This wallet holds no ${tok.symbol} right now (block ${now.block}). Ballots are taken from holders only.`, { wallet: b.wallet });
    const ev = record({ t: "ballot", motion: b.motion, wallet: b.wallet, choice: b.choice, nonce: b.nonce, sig: b.sig, at: new Date(nowMs).toISOString(), seenBlock: String(now.block) });
    return { accepted: true, replaced: !!prev, previousNonce: prev?.nonce ?? null, ballot: publicBallot(ev), provisional: { block: String(now.block), raw: String(now.row.raw), weight: String(uiWeight(now.row.raw, now.multiplier)), multiplier: String(now.multiplier) } };
  }

  async function propose(input, { id }) {
    nowMs = await clock();
    const p = parseMotion(input, tokens);
    if (!(await motionSignatureOk(p))) throw new BallotError("signature", "The signature does not match this motion text.");
    const recent = [...proposals.values()].filter((x) => x.wallet.toLowerCase() === p.wallet.toLowerCase() && nowMs - Date.parse(x.at) < DAY);
    if (recent.length) throw new BallotError("rate", "One motion per wallet per 24 hours.", 429);
    if ([...proposals.values()].some((x) => x.wallet.toLowerCase() === p.wallet.toLowerCase() && x.nonce === p.nonce)) throw new BallotError("replay", "This signed motion was already sent.");
    let now;
    try { now = await reader.balanceNow(tokens[p.token].address, p.wallet); } catch { throw new BallotError("chain", "The chain did not answer. Nothing was saved. Try again.", 502); }
    if (!isPlainAccount(now.row.code)) throw new BallotError("contract", "Contracts cannot propose motions.");
    if (now.row.raw === 0n) throw new BallotError("no-tokens", `This wallet holds no ${p.token} right now. Only holders of the token can propose.`);
    record({ t: "proposal", id, ...p, at: new Date(nowMs).toISOString(), seenBlock: String(now.block) });
    return { id, status: "pending", note: "Hidden until an admin approves it." };
  }

  function review(id, decision, closeAt) {
    const p = proposals.get(id);
    if (!p) throw new BallotError("motion", "Unknown proposal.", 404);
    if (p.status !== "pending") throw new BallotError("state", `Already ${p.status}.`);
    if (!["approved", "rejected"].includes(decision)) throw new BallotError("shape", "Decision must be approved or rejected.");
    if (decision === "approved" && !(Date.parse(closeAt) > Date.now())) throw new BallotError("shape", "Pick a closing time in the future.");
    record({ t: "review", id, decision, closeAt: decision === "approved" ? new Date(closeAt).toISOString() : null, at: new Date().toISOString() });
    return proposals.get(id);
  }

  /** Counts a motion at its closing block. Returns the minutes, or null if the chain has not reached the closing time. */
  async function close(id) {
    const m = motions.get(id);
    if (!m) throw new BallotError("motion", "Unknown motion.", 404);
    if (closed.has(id)) return closed.get(id);
    nowMs = await clock();
    const closeTs = Math.floor(Date.parse(m.closeAt) / 1000);
    if (nowMs < closeTs * 1000) return null;
    const blk = await reader.firstBlockAtOrAfter(closeTs);
    if (!blk) return null;
    const tok = tokenOf(m), list = [...(ballots.get(id)?.values() || [])].filter((b) => Date.parse(b.at) < closeTs * 1000).sort((a, b) => a.wallet.localeCompare(b.wallet));
    let read = null, failure = null;
    try { read = await reader.balancesAtWithRetry(tok.address, list.map((b) => b.wallet), blk.number); } catch (e) { failure = e.shortMessage || e.message || "read failed"; }
    const totals = { for: 0n, against: 0n, abstain: 0n };
    const rows = list.map((b, i) => {
      const r = read?.rows[i];
      const base = { wallet: b.wallet, choice: b.choice, nonce: b.nonce, sig: b.sig, receivedAt: b.at };
      if (!r) return { ...base, raw: "0", weight: "0", counted: false, note: "not counted: balance at the closing block could not be read" };
      if (!isPlainAccount(r.code)) return { ...base, raw: String(r.raw), weight: "0", counted: false, note: "not counted: contract at the closing block" };
      const weight = uiWeight(r.raw, read.multiplier);
      if (r.raw === 0n) return { ...base, raw: "0", weight: "0", counted: false, note: "no tokens at the closing block" };
      totals[CHOICE_NAMES[b.choice]] += weight;
      return { ...base, raw: String(r.raw), weight: String(weight), counted: true, note: weight !== r.ui ? "token balanceOfUI differs" : "" };
    });
    const counted = totals.for + totals.against + totals.abstain;
    const supplyUI = read ? read.supplyUI : 0n;
    const minutes = {
      kind: "floorvote-minutes", version: 1, demo,
      motion: { id: m.id, title: m.title, text: m.text, kind: m.kind, company: m.company, closeAt: m.closeAt, sources: m.sources || [], realVote: m.realVote || null },
      token: { symbol: tok.symbol, address: tok.address, chainId: demo ? "demo" : 4663 },
      closing: { block: String(blk.number), hash: blk.hash, timestamp: blk.timestamp, rule: "first block with timestamp >= closeAt" },
      status: read ? "counted" : "not counted", failure,
      multiplier: read ? String(read.multiplier) : "0", supply: read ? String(read.supply) : "0", supplyUI: String(supplyUI),
      totals: { for: String(totals.for), against: String(totals.against), abstain: String(totals.abstain) },
      turnoutBps: supplyUI > 0n ? String((counted * 10_000n) / supplyUI) : "0",
      turnoutPpm: supplyUI > 0n ? String((counted * 1_000_000n) / supplyUI) : "0",
      result: !read ? "not counted" : totals.for > totals.against ? "carried" : totals.for === totals.against ? (counted ? "tied" : "no votes") : "not carried",
      ballots: rows,
      root: merkleRoot(rows.map((r) => leafOf(r))),
      notice: NOTICE, countedAt: new Date().toISOString(),
    };
    minutes.counter = counter.address;
    minutes.counterSig = await counter.signMessage({ message: minutesStatement(minutes) });
    record({ t: "closed", motion: id, at: minutes.countedAt, minutes });
    onMinutes(minutes);
    return minutes;
  }

  const publicBallot = (b) => ({ wallet: b.wallet, choice: CHOICE_NAMES[b.choice], nonce: b.nonce, sig: b.sig, at: b.at });
  async function status(m) {
    if (closed.has(m.id)) return closed.get(m.id).status === "counted" ? "closed" : "not counted";
    return (await clock()) < Date.parse(m.closeAt) ? "open" : "counting";
  }
  async function list() {
    const out = [];
    for (const m of motions.values()) out.push({ id: m.id, token: m.token, company: m.company, kind: m.kind, title: m.title, closeAt: m.closeAt, realVote: m.realVote, origin: m.origin, status: await status(m), ballots: ballots.get(m.id)?.size || 0, demo });
    return out;
  }
  async function detail(id) {
    const m = motions.get(id);
    if (!m) return null;
    const bs = [...(ballots.get(id)?.values() || [])].map(publicBallot);
    return { motion: { ...m, approved: undefined }, status: await status(m), ballots: bs, minutes: closed.has(id) ? { status: closed.get(id).status, root: closed.get(id).root } : null, demo };
  }
  /** Weights at the latest block. Shown as "provisional" only: the count that matters is read at the closing block. */
  async function provisional(id) {
    const m = motions.get(id);
    if (!m || closed.has(id)) return null;
    const tok = tokenOf(m), list = [...(ballots.get(id)?.values() || [])];
    const h = await reader.head();
    const totals = { for: 0n, against: 0n, abstain: 0n };
    if (!list.length) return { block: String(h.number), totals: { for: "0", against: "0", abstain: "0" }, rows: [] };
    const r = await reader.balancesAt(tok.address, list.map((b) => b.wallet), h.number);
    const rows = list.map((b, i) => {
      const w = isPlainAccount(r.rows[i].code) ? uiWeight(r.rows[i].raw, r.multiplier) : 0n;
      totals[CHOICE_NAMES[b.choice]] += w;
      return { wallet: b.wallet, weight: String(w) };
    });
    return { block: String(h.number), multiplier: String(r.multiplier), supplyUI: String(r.supplyUI), totals: { for: String(totals.for), against: String(totals.against), abstain: String(totals.abstain) }, rows };
  }
  return {
    castBallot, propose, review, close, list, detail, provisional,
    minutes: (id) => closed.get(id) || null,
    motion: (id) => motions.get(id) || null,
    motionIds: () => [...motions.keys()],
    ballotsOf: (id) => [...(ballots.get(id)?.values() || [])],
    pending: () => [...proposals.values()].filter((p) => p.status === "pending"),
    refused: () => [...refused],
    reader,
  };
}

export const normalizeWallet = (w) => getAddress(w);
