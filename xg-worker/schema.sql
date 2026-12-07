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

-- Small key/value store (today's schedule).
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
