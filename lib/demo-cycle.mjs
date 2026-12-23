// DEMO: the full cycle on the local test ledger, so a visitor can see a closed motion before any real one closes.
// Signed with public development keys. Kept in its own log file; never mixed with real ballots.
import { ballotTypedData } from "./ballot.mjs";
import { createMeeting, memoryLog } from "./meeting.mjs";
import { createDemoLedger, demoAccount, DEMO_TOKEN, DEMO_CLOSE_BLOCK, demoCloseAt, DEMO_T0 } from "./demo.mjs";

export const DEMO_MOTION = Object.freeze({
  id: "demo-cycle", token: "DEMO", company: "Demo company", kind: "DEMO motion",
  title: "DEMO: publish every holder question asked at the annual meeting",
  text: "Demo data on a local test ledger. Five test wallets, one pool contract, one replaced ballot, one transfer before closing and one wallet with no tokens.",
  closeAt: demoCloseAt(), realVote: null, sources: [],
});
export const SANDBOX_MOTION = Object.freeze({ ...DEMO_MOTION, id: "demo-sandbox", title: "DEMO sandbox: try to break the count", text: "Your own copy of the demo ledger. Nothing you do here is saved." });

export const demoTokens = () => ({ DEMO: { ...DEMO_TOKEN } });
export async function signDemoBallot(name, motion, choice, nonce) {
  const acc = demoAccount(name);
  const b = { motion, choice, wallet: acc.address, nonce: String(nonce) };
  return { ...b, sig: await acc.signTypedData(ballotTypedData(b)) };
}

export function demoMeeting({ log = memoryLog(), counter, motion = DEMO_MOTION, ledger = createDemoLedger() } = {}) {
  return { ledger, meeting: createMeeting({ log, reader: ledger, tokens: demoTokens(), seed: [motion], counter, demo: true, clock: async () => (DEMO_T0 + Number((await ledger.head()).number)) * 1000 }) };
}

/** Plays the scripted cycle into an empty demo meeting and closes it. Idempotent: does nothing if already closed. */
export async function playDemo({ meeting, ledger }) {
  if (meeting.minutes(DEMO_MOTION.id)) return meeting.minutes(DEMO_MOTION.id);
  const id = DEMO_MOTION.id, cast = async (...a) => meeting.castBallot(await signDemoBallot(...a)).catch((e) => ({ refused: e.code }));
  await cast("ada", id, 1, 1);
  await cast("ben", id, 1, 1);
  await cast("ben", id, 2, 2); // replaces the first ballot
  await cast("ben", id, 1, 1); // replay of the old nonce: refused
  await cast("cleo", id, 1, 1);
  await cast("dev", id, 1, 1); // holds no tokens: refused
  const edited = await signDemoBallot("eli", id, 1, 1);
  await meeting.castBallot({ ...edited, choice: 2 }).catch(() => {}); // edited after signing: refused
  ledger.transfer(demoAccount("cleo").address, demoAccount("eli").address, ledger.rawAt(demoAccount("cleo").address, 1000n)); // cleo moves everything to eli
  await cast("eli", id, 1, 1);
  await cast("ada", id, 3, 2); // ada changes her mind to abstain
  ledger.advanceTo(DEMO_CLOSE_BLOCK + 5n);
  return meeting.close(id);
}
