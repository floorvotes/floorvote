# Floorvote

| | |
|---|---|
| Website | https://floorvote.xyz |
| X | [@floorvotes](https://x.com/floorvotes) |
| Contract address ($FVOTE, Robinhood Chain) | [`0xF6A83B3012B1b5724605b9765461e9745F0Aeb09`](https://ponsfamily.com/launchpad/0xF6A83B3012B1b5724605b9765461e9745F0Aeb09) |

Stock tokens give you the price but not the vote. Floorvote lets holders run their own meeting: connect a wallet, sign a
ballot, and the result is counted by how many tokens each wallet really holds at one closing block on Robinhood Chain.

Non-binding. A public record kept by token holders. Not sent to any company. **Not audited.**

## Quick start

```sh
npm install
npm run admin-password   # writes ADMIN-PASSWORD.txt (gitignored) and data/admin.json
npm run build            # web-src/ -> web/
npm start                # http://127.0.0.1:5710
npm test                 # unit + HTTP + CLI tests, no network
npm run test:fork        # needs Foundry's anvil: local fork of Robinhood Chain, real NVDA token code
```

Node 20+ (tested on Node 26). The server reads Robinhood Chain over public RPCs (`RPC_URLS` to override). It holds no
wallet key and never sends a transaction. Its only key (`data/counter-key.json`, generated on first start) signs the
minutes text.

## How a ballot is counted

1. **Sign.** EIP-712 typed data `Ballot { motion, choice, wallet, chainId, nonce }`, domain `Floorvote / 1 / 4663`.
2. **Box.** The server recovers the signer, refuses a nonce that is not higher than the wallet's last one, and refuses
   wallets that hold none of the token right now or are contracts. A higher nonce replaces the wallet's earlier ballot.
3. **Count.** The closing block is the first block at or after the closing time. Each wallet's balance is read at that
   block and weighted `floor(balanceOf x uiMultiplier / 1e18)` (the token's own `balanceOfUI` rule, ERC-8056). Tokens
   moved to a second wallet are only in one place at that block. Public RPCs keep only recent state, so balances are read
   as soon as the block lands, retried over two RPCs, and otherwise the motion is marked **not counted**. Nothing is guessed.
4. **Minutes.** Every ballot, weight, totals, turnout against `totalSupplyUI`, and a Merkle root, signed by the counter.
   `/verify` and the CLI re-check all of it from the file alone.

## CLI

```sh
node bin/floorvote.mjs motions [--api http://127.0.0.1:5710]
node bin/floorvote.mjs verify minutes.json [--counter 0x...]
node bin/floorvote.mjs ballot --dry --motion ID --choice for|against|abstain [--nonce N]   # never sends
```

## Pages and API

Pages: `/`, `/motions`, `/motion/<id>`, `/minutes/<id>`, `/verify`, `/docs`, `/status`, `/admin`.
API: see `/docs#api`. Storage: `data/ballots.jsonl` (append-only, fsync per line, a torn last line is dropped on start),
`data/minutes/<id>.json` (atomic rename). Demo data lives in `data/demo.jsonl` and never mixes with real counts.

## Repo layout

```
bin/floorvote.mjs     CLI
lib/ballot.mjs        typed data, signature checks, Merkle, verifyMinutes (runs in Node, browser, CLI)
lib/meeting.mjs       intake rules, replacement, closing-block tally, minutes
lib/chain.mjs         Robinhood Chain reads pinned to a block (no keys, no writes)
lib/store.mjs         append-only log + atomic JSON
lib/motions.mjs       seed motions with SEC EDGAR links
lib/demo*.mjs         DEMO ledger with public development keys
server/               HTTP server, admin links strip
web-src/              pages, CSS, scripts (layered hero, 2D story canvas, wallet signing)
scripts/              build, screenshots, Lighthouse, source check, admin password
test/                 unit, server, CLI, local-fork and browser wallet tests
config/tokens.json    stock token list
```

Not in the repo (gitignored): `data/`, `web/`, `ADMIN-PASSWORD.txt`, `shots/`, `work/`, `node_modules/`.

## Limits

One server, one counter key and one admin. The append-only log, signed minutes and Merkle root make tampering visible,
not impossible. The browser can check signatures, arithmetic and the root, but not on its own that each balance is the
real one at the closing block; an archive node can. A wallet with more tokens counts more. Stock token holders have no
legal or beneficial rights in the shares (Robinhood's wording), and this project does not change that. Nothing here is
run by, endorsed by or sent to Robinhood or any listed company.

## License

MIT, see LICENSE.
