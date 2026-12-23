// node --test test/cli.test.mjs   The floorvote CLI: verify a minutes file offline, catch an edit, build a dry ballot.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { demoMeeting, playDemo } from "../lib/demo-cycle.mjs";
import { ballotSignatureOk } from "../lib/ballot.mjs";
const cli = (...a) => spawnSync(process.execPath, ["bin/floorvote.mjs", ...a], { encoding: "utf8", env: { ...process.env, FLOORVOTE_KEY: "" } });

test("cli verify: demo minutes verify; an edited file fails with exit 1", async () => {
  const counter = privateKeyToAccount(generatePrivateKey());
  const m = await playDemo(demoMeeting({ counter }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fvc-")), f = path.join(dir, "m.json"), g = path.join(dir, "bad.json");
  fs.writeFileSync(f, JSON.stringify(m)); fs.writeFileSync(g, JSON.stringify({ ...m, totals: { ...m.totals, against: "1" } }));
  const ok = cli("verify", f, "--counter", counter.address);
  assert.equal(ok.status, 0, ok.stdout); assert.match(ok.stdout, /VERIFIED/);
  const bad = cli("verify", g);
  assert.equal(bad.status, 1); assert.match(bad.stdout, /FAIL\s+totals/);
});

test("cli ballot --dry: prints a ballot whose signature checks, sends nothing", async () => {
  const r = cli("ballot", "--dry", "--motion", "msft-2026-chair-ceo", "--choice", "against", "--nonce", "9");
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout.slice(0, r.stdout.indexOf("\n#")));
  assert.equal(j.choice, 2); assert.equal(j.nonce, "9");
  assert.equal(await ballotSignatureOk(j), true);
  assert.equal(cli("ballot", "--motion", "x", "--choice", "for").status, 64);
});
