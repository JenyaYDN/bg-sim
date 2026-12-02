-- One row per game (+1 row in the unique index); boards of selected combats in a separate row.
CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY,                 -- rowid: aggregation watermark
  install TEXT NOT NULL,                  -- random id of one BG Sim installation (no account, no name)
  start TEXT NOT NULL,                    -- game start (ISO), with install: one game is stored once
  received TEXT NOT NULL,
  app TEXT, mode TEXT NOT NULL,           -- 'solo' | 'duos'
  hero TEXT NOT NULL, place INTEGER NOT NULL, turns INTEGER,
  rating INTEGER NOT NULL DEFAULT -1,     -- rating bracket (floor to 1000), -1 = unknown (NULL would break the counters' keys)
  tribes INTEGER NOT NULL DEFAULT 0,      -- lobby types as a bit mask (see TRIBES in src/index.js)
  my_tribe TEXT,                          -- type with 3+ minions in the last combat, NULL = mixed
  combats TEXT NOT NULL DEFAULT '[]',     -- JSON: [{turn, res, dmg, engine, p (predicted chance of the actual result), blk:[card ids]}]
  UNIQUE (install, start)
);
CREATE TABLE IF NOT EXISTS boards (game_id INTEGER PRIMARY KEY, data BLOB NOT NULL);  -- gzip JSON of the selected combats
CREATE TABLE IF NOT EXISTS agg_state (k TEXT PRIMARY KEY, v INTEGER NOT NULL);         -- 'last_id' watermark
CREATE TABLE IF NOT EXISTS agg_hero (hero TEXT, rating INTEGER, games INTEGER, sum_place INTEGER, top4 INTEGER, wins INTEGER, PRIMARY KEY (hero, rating));
CREATE TABLE IF NOT EXISTS agg_tribe (kind TEXT, tribe TEXT, rating INTEGER, games INTEGER, sum_place INTEGER, top4 INTEGER, wins INTEGER, PRIMARY KEY (kind, tribe, rating));
CREATE TABLE IF NOT EXISTS agg_engine (engine TEXT PRIMARY KEY, combats INTEGER, top1 INTEGER, sum_p REAL);
CREATE TABLE IF NOT EXISTS agg_blocker (card TEXT PRIMARY KEY, combats INTEGER);
CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY, at TEXT, json TEXT);
