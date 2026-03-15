# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev      # Start dev server with HMR (proxies /api/* to https://liiga.fi)
npm run build    # Production build (outputs to dist/)
npm run lint     # Run ESLint
npm run preview  # Preview production build
```

## Architecture

This is a React + Vite dashboard for Finnish ice hockey (Liiga) game statistics.

**Data flow:**
1. User enters a game ID and season year in `GameInput`
2. `useGameData` hook (in `src/hooks/`) fetches from `/api/v2/games/stats/{year}/{gameId}` — proxied to `https://liiga.fi` by Vite in dev
3. Raw API response contains `homeTeam` and `awayTeam` arrays with period-by-period player/goalie data
4. `src/utils/statsHelpers.js` aggregates the raw data: `aggregatePlayerStats()`, `aggregateGoalieStats()`, `getPeriodSummaries()`, `getTeamTotals()`
5. `GameDashboard` receives the aggregated data and renders specialized child components

**Component responsibilities** (`src/components/`):
- `GameDashboard` — main container, distributes data to all other components
- `GameHeader` — score and game summary
- `PeriodBreakdown` — per-period charts (Recharts)
- `PlayerStatsTable` — skater stats table
- `GoalieStats` — goalie performance
- `PowerPlayStats` — special teams analysis
- `AdvancedMetrics` — advanced statistics visualization

**Styling:** Tailwind CSS with a dark theme (slate-900 bg, slate-100 text). UI labels are in Finnish.
