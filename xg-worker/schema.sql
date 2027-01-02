-- D1 schema for the live xG worker. Apply with:
--   npx wrangler d1 execute liiga-xg --remote --file=schema.sql

-- Per-game xG state. shots = {"shooterId:gameTime": {xG, confidence}};
-- player_xg = cumulative API xG per player at the last poll (used for diffing).
CREATE TABLE IF NOT EXISTS game_xg (
  season TEXT NOT NULL,
  game_id INTEGER NOT NULL,
  player_xg TEXT NOT NULL,
  shots TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (season, game_id)
);

-- Puck possession log, one row per poll that brought new totals. home/away/contested =
-- seconds of control so far in the period; game_time = game clock in seconds, read on every
-- other poll (NULL otherwise). The two come from different API responses, so each has the
-- time (epoch s) its copy was fetched.
CREATE TABLE IF NOT EXISTS game_possession (
  season TEXT NOT NULL,
  game_id INTEGER NOT NULL,
  period INTEGER NOT NULL,
  home REAL NOT NULL,
  away REAL NOT NULL,
  contested REAL NOT NULL,
  sampled_at INTEGER NOT NULL,
  game_time INTEGER,
  clock_at INTEGER,
  PRIMARY KEY (season, game_id, period, home, away, contested)
) WITHOUT ROWID;

-- Small key/value store (today's schedule).
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
