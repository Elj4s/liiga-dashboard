# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # Start dev server with HMR (proxies /api/* to https://liiga.fi)
npm run build    # Production build (outputs to dist/)
npm run lint     # Run ESLint
npm run preview  # Preview production build
```

Deno xG worker (in `xg-worker/`):
```bash
deno run --allow-net --allow-env --unstable-kv --unstable-cron main.ts
```

## Architecture

React + Vite dashboard for Finnish ice hockey (Liiga) game statistics, with a Deno Deploy background worker for live xG computation.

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
- **Deno worker** (`xg-worker/main.ts`) — background service on Deno Deploy

### xG storage (three layers)

1. **Deno KV** (worker state) — previous shots, player xG maps, shot→xG maps, confidence maps, dirty flags
2. **GitHub Pages** (`data/xg/{season}/{gameId}.json`) — worker pushes every 2 minutes to `gh-pages` branch
3. **localStorage** (`liiga-xg:{year}:{gameId}`) — frontend fallback cache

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

- **Frontend:** GitHub Pages via `.github/workflows/deploy.yml` — builds, preserves `data/xg/` from previous `gh-pages` deploy, publishes to `gh-pages` branch. Base path: `/liiga-dashboard/`
- **Deno worker:** Deno Deploy with env vars `GITHUB_TOKEN`, `GITHUB_REPO`, `SEASON`

## Conventions

- **UI language:** All labels in Finnish (e.g., "Erä" for period, "Maali" for goal, "Jatkoaika" for overtime)
- **Styling:** Tailwind CSS with light theme (white/gray backgrounds, slate text). No dark mode.
- **Date/time:** Finnish locale and 24-hour format
