# LARP audit: every claim on the site and its evidence

Checked 2026-12-22 (UTC). `node scripts/verify-sources.mjs` re-opens every external source and checks each quoted phrase
and number (last run: 12/12 sources HTTP 200, all phrases matched). Labels: **real** = from a live system or a primary
source; **local fork** = anvil fork of Robinhood Chain on this machine; **demo** = local test ledger with public keys.

| Claim on the site | Where | Evidence | Label |
|---|---|---|---|
| Stock tokens "do not grant investors any legal or beneficial rights in, or against the issuer of, those underlying securities" | home quote, table, footer | robinhood.com/rhj/stocktokens and docs.robinhood.com/chain/stock-tokens, phrase matched by verify-sources | real |
| Tokens backed 1:1 by the share; dividends reinvested, multiplier rises | home table | robinhood.com/rhj/stocktokens FAQ, phrases matched | real |
| Multiplier is `uiMultiplier()`, ERC-8056 | home story, docs | docs.robinhood.com/chain/stock-tokens, phrases matched; function read on chain for MSFT TSLA GOOGL NVDA COST (`work/probe.mjs`) | real |
| weight = floor(raw x uiMultiplier / 1e18) equals the token's own rule | docs, story | COST: totalSupply x uiMultiplier / 1e18 == totalSupplyUI exactly (LOG); fork test: ben's weight == balanceOfUI at the closing block | real + local fork |
| Microsoft meeting 8 Dec 2026, 6,294,324,822 shares present or by proxy | home facts | Microsoft 8-K filed 9 Dec 2026, matched | real |
| MSFT chair/CEO split: not approved, 22.68% for (1,164,849,622 / 3,970,358,823 / 26,911,691) | motion | same 8-K, matched; board recommended AGAINST: MSFT proxy 21 Oct 2026, matched | real |
| Tesla say-on-pay approved 3 Dec 2026 (2,514,222,593 / 388,109,667 / 6,503,148) | motion | Tesla 8-K 3 Dec 2026, matched | real |
| Costco meeting 21 Jan 2027, record date 13 Nov 2026, say-on-pay is Proposal 3, board recommends FOR, one vote per share | motion, home table | Costco DEF 14A 9 Dec 2026, matched | real |
| Alphabet equal voting not approved (3,847,324,128 / 8,502,953,219); Class B ten votes | motion | Alphabet 8-K 11 Jun 2026, matched | real |
| NVIDIA simple-majority proposal approved, non-binding (14,589,671,908 / 2,210,282,205) | motion | NVIDIA 8-K 30 Jun 2026, matched | real |
| MSFT token supply in shares-equivalent | home facts, status | read live: `totalSupplyUI()` at the latest block via `/api/token/MSFT`, block number shown next to it | real, live |
| "Ballots cast here so far: 0" | home facts | live count from `data/ballots.jsonl` via `/api/motions`; 0 at the time of writing | real, live |
| Public RPCs have no archive; official RPC served ~3,000 blocks back, publicnode 50 to 500 | docs, FAQ | probes in LOG: publicnode 403 "Archive requests require a personal token" at -500; official RPC served -3000 | real (measured) |
| Block time about 0.11 s | docs | 1,000 blocks = 112 s on the official RPC (LOG) | real (measured) |
| Moved tokens count once at the closing block | story, refusal 04 | `test/unit.test.mjs` double count; `test/fork.test.mjs` on a local fork with the real NVDA token | demo + local fork |
| Edited ballot, replayed nonce, empty wallet are refused | refusals | unit + server tests; reproducible on the page (sandbox copy of the demo ledger) | demo |
| Contracts never count | story, docs | signature recovery cannot match a contract; code check at intake and at closing; fork test refuses a made-up signature for a holder contract | local fork + demo |
| Minutes verify in the browser and CLI | verify, CLI | `lib/ballot.mjs verifyMinutes`, `test/cli.test.mjs`; CLI output on the page captured from a real local run | demo |
| Demo minutes: block 110, for 2,100 / against 2,625 / abstain 4,200, turnout 14.52% | story canvas minutes sheet (labelled DEMO), "closing block 110 (demo)", CLI block | produced by `lib/demo-cycle.mjs`, labelled DEMO everywhere | demo |
| "No gas, never a transaction" | hero, FAQ | the site only calls `eth_signTypedData_v4`, `eth_requestAccounts`, `eth_chainId`, `wallet_switchEthereumChain`/`wallet_addEthereumChain`; see `web-src/js/wallet.js` | real (code) |
| Floorvote token | FAQ | "Not yet. Its role is planned and not decided." brand.json launched: false, no ticker, no CA, no buy button | planned |
| Not audited | hero line, footer, docs, README | true | real |
| Gold bead from the punched card | home, punch section | a browser-only preview: the caption says "preview bead, kept in this browser, never counted"; nothing is signed or sent (`web-src/js/page-home.js`); the real-ballot count next to it is read live from `/api/motions` | demo |
| Hero and story artwork (herald, seal, mosaic sky) | hero, story, footer | our own generated layers in `assets-src/`, cut by `scripts/cutout.py`; no real person, company mark or religious symbol | real (own asset) |

Not claimed anywhere: users, partners, audits, Robinhood or company involvement, any binding effect.
