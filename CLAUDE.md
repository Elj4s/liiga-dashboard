# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # Start dev server with HMR (proxies /api/* to https://liiga.fi)
npm run build    # Production build (outputs to dist/)
npm run lint     # Run ESLint
npm run preview  # Preview production build
```

Cloudflare xG worker (in `xg-worker/`):
```bash
npm run dev        # wrangler dev --test-scheduled (trigger cron: curl "localhost:8787/__scheduled?cron=*+*+*+*+*")
npm run typecheck
npm run deploy     # wrangler deploy
npm run db:init    # apply schema.sql to the remote D1 database
```

## Architecture

React + Vite dashboard for Finnish ice hockey (Liiga) game statistics, with a Cloudflare Worker (cron + D1) for live xG computation.

### Frontend data flow

1. User authenticates via `Login` (SHA-256 hash check, sessionStorage-based session)
2. `GameInput` lets user select season, tournament, week, and game — fetches weekly game lists from `/api/v2/games`
3. `useGameData` hook fetches three endpoints in parallel:
   - `/api/v2/games/stats/{year}/{gameId}` — player/goalie stats per period
   - `/api/v2/games/{year}/{gameId}` — game metadata (started/ended flags)
   - `/api/v2/shotmap/{year}/{gameId}` — shot events with coordinates
4. `statsHelpers.js` aggregates raw data: `aggregatePlayerStats()`, `aggregateGoalieStats()`, `getPeriodSummaries()`, `getTeamTotals()`
5. `GameDashboard` distributes processed data to child components

### API proxy

- **Dev:** Vite proxies `/api/*` to `https://liiga.fi` (configured in `vite.config.js`)
- **Prod:** `useGameData` sets `API_BASE = 'https://liiga.fi'` and fetches directly

### Live mode & game status

- Auto-detects game status from API: `upcoming` / `live` / `ended`
- **Live:** Polls all three endpoints every 20 seconds; auto-stops when game ends
- **Upcoming:** Checks game status every 60 seconds; auto-starts live polling when game begins

### xG enrichment system

The Liiga API provides cumulative `expectedGoalsPlayer` per player per period, but no per-shot xG. The system reverse-engineers per-shot xG by diffing consecutive snapshots:

1. Compare `prevPlayerXG[playerId]` vs `currentPlayerXG[playerId]`
2. Find new shots for that player since last poll
3. Distribute the delta equally: `perShotXG = delta / numNewShots`
4. Track confidence: `1 / numNewShots` (100% if single shot, lower if batched)

This algorithm runs identically in two places:
- **Frontend** (`statsHelpers.js` → `enrichShotsWithXG()`) — during live polling
- **Cloudflare worker** (`xg-worker/src/xg.ts`, driven by `xg-worker/src/index.ts`) — two game updates per minute, live games taking turns

### xG storage (three layers)

1. **Cloudflare D1** (`game_xg` table) — per-game cumulative player xG (for diffing) + per-shot xG/confidence; `meta` holds today's schedule. Served at `GET {VITE_XG_API_URL}/xg/{season}/{gameId}` (15 s cache)
2. **localStorage** (`liiga-xg:{year}:{gameId}`) — frontend fallback cache

The worker also logs puck possession every ~30 s during games (`game_possession` table, served at `GET /possession/{season}/{gameId}`): the API only has running period totals, so the history can't be fetched afterwards. Collected for refitting the momentum chart (`src/utils/momentum.js`); the frontend doesn't use it yet.

Frontend loads remote xG first, falls back to localStorage. Every 6 polls (~2 min) refreshes remote data.

### Shotmap coordinate system

- API coordinates: X 0–1024, Y 0–514 (matches Liiga.fi's 1024×514 rink image, European rink 60m × 30m)
- SVG viewport: 200 × 100 (2:1 aspect ratio)
- Home team always attacks right; coordinates flip 180° if needed
- Goal lines at 13.3 SVG units (4m from boards); shots clamped to stay within

### Component responsibilities (`src/components/`)

- `GameDashboard` — main container, distributes data, shows status badge (live/upcoming/ended)
- `GameInput` — season/tournament/week/game selectors
- `GameHeader` — final score and period scores
- `ShotMap` — interactive SVG rink with timeline playback, per-shot xG tooltips with confidence badges
- `PeriodBreakdown` — per-period charts (Recharts)
- `PlayerStatsTable` — sortable skater stats (goals, assists, TOI, xG, Corsi%, pass accuracy)
- `GoalieStats` — goalie save percentage and performance
- `PowerPlayStats` — special teams analysis
- `AdvancedMetrics` — xG flow, Corsi/Fenwick trends, TOI distribution charts

### Deployment

- **Frontend:** GitHub Pages via `.github/workflows/deploy.yml` (Pages source: GitHub Actions). Base path: `/liiga-dashboard/`
- **xG worker:** Cloudflare Workers Free plan, `wrangler deploy` from `xg-worker/`. Two crons every minute during game hours, Sept–May (UTC): `* 9-22 …` runs xG and keeps the schedule, `*/1 9-22 …` logs possession. Both exit after one D1 read unless a game is live. The tight limit is 10 ms CPU per run (separate for each cron): large responses cost CPU even unparsed, and overruns get killed once they continue, so check `cpuTime` with `wrangler tail liiga-xg --format json` using 8 live games after changes. New cron triggers take a few minutes to start. Frontend gets the worker URL from the `XG_API_URL` repo variable (→ `VITE_XG_API_URL` at build).
- **Season naming:** Liiga names seasons by end year (Sept 2026 → `2027`); both frontend and worker derive it from the date.
- **Liiga API quirks:** `/api/v2/games/{season}/{id}` nests `started`/`ended` under `game`. `week=` numbers skip break weeks, so they can't be computed from the date (worker binary-searches them). The full-season games list is ~2.4 MB — avoid it in the worker (Free plan CPU limit).

## Conventions

- **UI language:** All labels in Finnish (e.g., "Erä" for period, "Maali" for goal, "Jatkoaika" for overtime)
- **Styling:** Tailwind CSS with light theme (white/gray backgrounds, slate text). No dark mode.
- **Date/time:** Finnish locale and 24-hour format
