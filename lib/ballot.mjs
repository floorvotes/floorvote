// Ballots, holder motions and minutes. The same file runs on the server, in the browser (verify page) and in the CLI,
// so the rules that check a ballot are the rules anyone can re-run.
import { verifyTypedData, recoverTypedDataAddress, verifyMessage, keccak256, encodePacked, getAddress, isAddress } from "viem";

export const CHAIN_ID = 4663;
export const DOMAIN = Object.freeze({ name: "Floorvote", version: "1", chainId: CHAIN_ID });
export const CHOICES = Object.freeze({ for: 1, against: 2, abstain: 3 });
export const CHOICE_NAMES = Object.freeze({ 1: "for", 2: "against", 3: "abstain" });
export const BALLOT_TYPES = Object.freeze({
  Ballot: [
    { name: "motion", type: "string" },
    { name: "choice", type: "uint8" },
    { name: "wallet", type: "address" },
    { name: "chainId", type: "uint256" },
    { name: "nonce", type: "uint256" },
  ],
});
export const MOTION_TYPES = Object.freeze({
  Motion: [
    { name: "token", type: "string" },
    { name: "title", type: "string" },
    { name: "text", type: "string" },
    { name: "wallet", type: "address" },
    { name: "chainId", type: "uint256" },
    { name: "nonce", type: "uint256" },
  ],
});
export const LIMITS = Object.freeze({ title: 90, text: 600, motionId: 64 });
export const ONE = 10n ** 18n;

export class BallotError extends Error {
  constructor(code, message, status = 422) { super(message); this.code = code; this.status = status; }
}

const SIG = /^0x[0-9a-fA-F]{130}$/;
const NONCE = /^[0-9]{1,30}$/;

/** Typed data for wallet.signTypedData / eth_signTypedData_v4. */
export function ballotTypedData(b) {
  return { domain: DOMAIN, types: BALLOT_TYPES, primaryType: "Ballot", message: { motion: b.motion, choice: Number(b.choice), wallet: getAddress(b.wallet), chainId: BigInt(CHAIN_ID), nonce: BigInt(b.nonce) } };
}
export function motionTypedData(m) {
  return { domain: DOMAIN, types: MOTION_TYPES, primaryType: "Motion", message: { token: m.token, title: m.title, text: m.text, wallet: getAddress(m.wallet), chainId: BigInt(CHAIN_ID), nonce: BigInt(m.nonce) } };
}

/** Shape check only. Throws BallotError with a plain reason. Returns a normalised ballot. */
export function parseBallot(b) {
  if (!b || typeof b !== "object") throw new BallotError("shape", "The ballot is not an object.");
  const choice = typeof b.choice === "string" ? CHOICES[b.choice] : Number(b.choice);
  if (typeof b.motion !== "string" || !b.motion || b.motion.length > LIMITS.motionId) throw new BallotError("shape", "Unknown motion.");
  if (![1, 2, 3].includes(choice)) throw new BallotError("shape", "Choice must be for, against or abstain.");
  if (typeof b.wallet !== "string" || !isAddress(b.wallet, { strict: false })) throw new BallotError("shape", "The wallet is not an address.");
  const nonce = String(b.nonce ?? "");
  if (!NONCE.test(nonce) || BigInt(nonce) < 1n) throw new BallotError("shape", "The nonce must be a positive whole number.");
  if (b.chainId != null && Number(b.chainId) !== CHAIN_ID) throw new BallotError("chain", `Signed for chain ${b.chainId}, this meeting is on chain ${CHAIN_ID}.`);
  if (typeof b.sig !== "string" || !SIG.test(b.sig)) throw new BallotError("shape", "The signature is missing or not 65 bytes.");
  return { motion: b.motion, choice, wallet: getAddress(b.wallet), chainId: CHAIN_ID, nonce, sig: b.sig.toLowerCase() };
}

/** True when the signature was made by `wallet` over exactly these fields. Contracts cannot produce one. */
export async function ballotSignatureOk(b) {
  try { return await verifyTypedData({ address: b.wallet, ...ballotTypedData(b), signature: b.sig }); } catch { return false; }
}
export async function ballotSigner(b) {
  try { return await recoverTypedDataAddress({ ...ballotTypedData(b), signature: b.sig }); } catch { return null; }
}

/** Plain text only: control characters removed, whitespace collapsed, length capped. Output is escaped by whoever renders it. */
export function cleanText(s, max) {
  if (typeof s !== "string") return "";
  return s.normalize("NFC").replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max + 1);
}
export function parseMotion(m, tokens) {
  if (!m || typeof m !== "object") throw new BallotError("shape", "The motion is not an object.");
  const title = cleanText(m.title, LIMITS.title), text = cleanText(m.text, LIMITS.text);
  if (title.length < 8) throw new BallotError("shape", "The title needs at least 8 characters.");
  if (title.length > LIMITS.title) throw new BallotError("length", `The title is longer than ${LIMITS.title} characters.`);
  if (text.length < 20) throw new BallotError("shape", "The text needs at least 20 characters.");
  if (text.length > LIMITS.text) throw new BallotError("length", `The text is longer than ${LIMITS.text} characters.`);
  if (title !== m.title || text !== m.text) throw new BallotError("text", "Plain text only: remove control characters and extra blank lines, then sign again.");
  const token = String(m.token || "").toUpperCase();
  if (!tokens[token]) throw new BallotError("token", "That token is not on the stock token list.");
  if (typeof m.wallet !== "string" || !isAddress(m.wallet, { strict: false })) throw new BallotError("shape", "The wallet is not an address.");
  const nonce = String(m.nonce ?? "");
  if (!NONCE.test(nonce) || BigInt(nonce) < 1n) throw new BallotError("shape", "The nonce must be a positive whole number.");
  if (typeof m.sig !== "string" || !SIG.test(m.sig)) throw new BallotError("shape", "The signature is missing or not 65 bytes.");
  return { token, title, text, wallet: getAddress(m.wallet), nonce, sig: m.sig.toLowerCase() };
}
export async function motionSignatureOk(m) {
  try { return await verifyTypedData({ address: m.wallet, ...motionTypedData(m), signature: m.sig }); } catch { return false; }
}

/** Shares-equivalent weight, as the token itself computes balanceOfUI: floor(raw * uiMultiplier / 1e18). */
export const uiWeight = (raw, multiplier) => (BigInt(raw) * BigInt(multiplier)) / ONE;

// ---------- Merkle tree over counted ballots ----------
/** One leaf per ballot: wallet, choice, nonce, raw balance, weight and the hash of its signature. */
export function leafOf(x) {
  return keccak256(encodePacked(["address", "uint8", "uint256", "uint256", "uint256", "bytes32"], [getAddress(x.wallet), Number(x.choice), BigInt(x.nonce), BigInt(x.raw), BigInt(x.weight), keccak256(x.sig)]));
}
const pair = (a, b) => (a < b ? keccak256(encodePacked(["bytes32", "bytes32"], [a, b])) : keccak256(encodePacked(["bytes32", "bytes32"], [b, a])));
/** Sorted leaves, sorted pairs, odd node carried up. Empty tree = 32 zero bytes. */
export function merkleRoot(leaves) {
  let level = [...leaves].map((l) => l.toLowerCase()).sort();
  if (!level.length) return "0x" + "0".repeat(64);
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? pair(level[i], level[i + 1]) : level[i]);
    level = next;
  }
  return level[0];
}
export function merkleProof(leaves, leaf) {
  let level = [...leaves].map((l) => l.toLowerCase()).sort(), idx = level.indexOf(leaf.toLowerCase());
  if (idx < 0) return null;
  const proof = [];
  while (level.length > 1) {
    const sib = idx ^ 1;
    if (sib < level.length) proof.push(level[sib]);
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? pair(level[i], level[i + 1]) : level[i]);
    level = next; idx >>= 1;
  }
  return proof;
}
export const verifyProof = (leaf, proof, root) => proof.reduce((h, p) => pair(h, p), leaf.toLowerCase()) === root.toLowerCase();

// ---------- Minutes ----------
/** The text the counter signs (EIP-191). Binds the motion, the closing block, the totals and the ballot root. */
export function minutesStatement(m) {
  return [
    "Floorvote minutes",
    `motion: ${m.motion.id}`,
    `token: ${m.token.symbol} ${m.token.address}`,
    `closing block: ${m.closing.block} ${m.closing.hash}`,
    `status: ${m.status}`,
    `for: ${m.totals.for}`,
    `against: ${m.totals.against}`,
    `abstain: ${m.totals.abstain}`,
    `supply: ${m.supplyUI}`,
    `ballots root: ${m.root}`,
  ].join("\n");
}

/**
 * Re-checks a minutes file from nothing but its own contents: every signature, every weight, the totals, the root and the
 * counter's signature. Returns { ok, checks: [{ name, ok, detail }] , rows: [...] }. Runs in the browser and in the CLI.
 */
export async function verifyMinutes(m, { counter } = {}) {
  const checks = [], rows = [];
  const add = (name, ok, detail = "") => (checks.push({ name, ok: !!ok, detail }), ok);
  if (!m || typeof m !== "object" || !Array.isArray(m.ballots) || !m.totals || !m.closing) {
    add("file", false, "Not a Floorvote minutes file."); return { ok: false, checks, rows };
  }
  const mult = BigInt(m.multiplier ?? 0);
  const totals = { for: 0n, against: 0n, abstain: 0n }, seen = new Set(), leaves = [];
  let sigBad = 0, weightBad = 0, dupes = 0;
  for (const x of m.ballots) {
    const b = { motion: m.motion.id, choice: x.choice, wallet: x.wallet, nonce: x.nonce, sig: x.sig };
    const sigOk = await ballotSignatureOk(b);
    const counted = x.counted !== false;
    const wOk = !counted ? BigInt(x.weight) === 0n : uiWeight(x.raw, mult) === BigInt(x.weight);
    const key = String(x.wallet).toLowerCase();
    if (seen.has(key)) dupes++; seen.add(key);
    if (!sigOk) sigBad++;
    if (!wOk) weightBad++;
    if (sigOk && counted) totals[CHOICE_NAMES[x.choice]] += BigInt(x.weight);
    leaves.push(leafOf(x));
    rows.push({ wallet: x.wallet, choice: CHOICE_NAMES[x.choice], nonce: x.nonce, raw: x.raw, weight: x.weight, counted, note: x.note || "", sigOk, weightOk: wOk });
  }
  add("signatures", sigBad === 0, `${m.ballots.length - sigBad} of ${m.ballots.length} ballots signed by the wallet they name`);
  add("one ballot per wallet", dupes === 0, dupes ? `${dupes} wallets appear twice` : `${seen.size} wallets, each once`);
  add("weights", weightBad === 0, `weight = floor(raw x ${m.multiplier} / 1e18) for every counted ballot${weightBad ? `; ${weightBad} do not match` : ""}`);
  const tOk = ["for", "against", "abstain"].every((k) => String(totals[k]) === String(m.totals[k]));
  add("totals", tOk, `for ${totals.for}, against ${totals.against}, abstain ${totals.abstain}`);
  const root = merkleRoot(leaves);
  add("ballots root", root === String(m.root).toLowerCase(), root);
  let sOk = false;
  try { sOk = await verifyMessage({ address: m.counter, message: minutesStatement(m), signature: m.counterSig }); } catch {}
  add("counter signature", sOk && (!counter || counter.toLowerCase() === String(m.counter).toLowerCase()), `signed by ${m.counter}`);
  return { ok: checks.every((c) => c.ok), checks, rows, totals };
}
