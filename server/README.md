# BG Sim community statistics server

The optional "share statistics" feature of BG Sim sends one small record per finished game to this server,
and every app downloads the aggregated result twice a day. It is a Cloudflare Worker with a D1 (SQLite)
database and is built to stay inside the **free** Workers plan: when a free daily limit is reached the
requests simply fail until 00:00 UTC (the app keeps unsent games and retries), nothing is ever billed.

| Endpoint | |
|---|---|
| `POST /v1/game` | one finished game (validated; unknown fields are dropped) |
| `GET /v1/stats` | the aggregated snapshot: heroes, lobby types, own types, per 1000-rating bracket, prediction accuracy |

A cron trigger (03:17 UTC) adds the games received since the last run to the counters and rebuilds the snapshot.
Boards of a few combats (card ids and stats only) are stored compressed while the database stays under 400 MB;
they are used to find cards the engine does not support yet.

## Running your own

```sh
cd server
npx wrangler d1 create bgsim-stats          # put the printed database_id into wrangler.jsonc
npx wrangler d1 execute bgsim-stats --remote --file schema.sql
npx wrangler deploy
```

Point BG Sim at it with the environment variable `BGSIM_STATS_URL=https://<your worker>.workers.dev`.
Local test: `npx wrangler dev --local --test-scheduled` (then `curl localhost:8787/__scheduled` runs the aggregation).
