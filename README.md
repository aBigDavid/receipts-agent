# Receipts 管家小票 🧶

**An approval-gated personal agent for Fly.io Hack-mas 2026** — built to run on a Sprite with the GitHub + Box connectors.

Your agent watches your GitHub world (failing CI, stale PRs, untriaged issues), proposes the next move in priority order, and **does nothing without your tap**. Every approve/reject becomes a **tamper-evident receipt** — who approved it, when, what it cost ($0), how many minutes it saved — hash-chained so the ledger can't be quietly rewritten. It survives Sprite sleep on persistent disk, and yes, it wears an ugly holiday sweater (toggleable, for the Ugliest Sweater prize and for taste).

## Why receipts?

Personal agents are getting write access to our repos, mail and money. The missing piece isn't capability — it's *accountability*. Receipts makes every agent action a two-step: **propose → you approve → receipt**. The daily briefing tells you what's waiting, what got done, and what it saved you, in one glance.

## Run it

Node ≥ 20, **zero dependencies** (stdlib only — tiny enough for the $1 no-card credit, sleeps happily between requests).

```sh
npm test          # 13 tests: proposals, hash chain, idempotency, persistence, briefing
npm start         # http://localhost:8080
```

## Live data vs demo (honest labeling)

- Set `RECEIPTS_GITHUB_GATEWAY_URL` to the Sprites GitHub connector gateway endpoint (optionally `RECEIPTS_GITHUB_GATEWAY_TOKEN`). Base URL form `http://sprite.internal/v1/gateway/github/<id>`; agent fetches `/search/issues?q=assignee:aBigDavid state:open` + `/user/repos?sort=updated`, normalizes repo+number, and the UI badge reads **LIVE via GitHub connector gateway**.
- If the gateway works but there are no assigned/open issue signals, the top 10 recently-updated repos surface as live `repo` signals (real `full_name`, age from `pushed_at`, open-issue count) with weekly-review/archive-check proposals — still LIVE, never demo.
- With no gateway configured (or if it errors / returns nothing at all), the agent uses built-in sample signals and the UI badge reads **DEMO DATA** in plain sight. Demo data is never passed off as live.
- Connector *writes* are approval-gated by design; until a write gateway is wired, an approval records the receipt and labels execution as simulated in the ledger itself.

## API

| Route | What |
|---|---|
| `GET /` | Sweater UI: briefing stats, approval queue, receipt ledger |
| `GET /api/state` | Signals, actions, receipts, chain validity, briefing |
| `GET /api/briefing` | Daily briefing (pending, minutes saved, cost) |
| `POST /api/archive-box` | Archive the ledger JSON to Box via the Box connector (also auto after every decision) |
| `POST /api/scan` | Re-scan connector/demo signals (never resurrects decided actions) |
| `POST /api/actions/:id/approve` · `/reject` | Decide → hash-chained receipt (idempotent) |
| `GET /api/receipts` | Ledger + `chainValid` |
| `GET /healthz` | Liveness + data source |

State persists to `data/ledger.json` (override with `DATA_DIR`; point it at the Sprite's persistent disk). Writes are atomic (tmp + rename).

## Deploy on a Sprite

1. Create the Sprite, connect the **GitHub connector** in the Fly dashboard, grant it to the Sprite.
2. Copy this folder in, set `PORT` and `DATA_DIR` to the persistent volume, set the gateway env vars from the connector.
3. `npm start`. Wake-on-HTTP does the rest.

## Built during Hack-mas

Dec 26 2026, for the Dec 26 – Jan 1 race. Grand + Ugliest Sweater, one entry, no card, no spend.

- Box archival: set `RECEIPTS_BOX_GATEWAY_URL` to the Sprites Box connector gateway; every approve/reject then uploads/versions `receipts-ledger.json` in the Box root (best-effort — a Box failure is recorded in state, never blocks the receipt). UI badge shows **receipts archived to Box** when configured.
- Writes: set `RECEIPTS_EXECUTE=1` to let an approved action with repo+number post a GitHub comment (or `triaged` label for triage actions) via the gateway; otherwise execution is labeled `simulated` in the receipt. Gateway failure/empty falls back to clearly-labeled demo data.
