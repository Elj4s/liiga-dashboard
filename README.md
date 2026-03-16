# Liiga-otteluanalyysi

Interactive dashboard for analyzing Finnish Liiga ice hockey games. Select any game from the current or past seasons and get a detailed statistical breakdown.

> **Huom:** Tämä sovellus on tarkoitettu vain henkilökohtaiseen käyttöön. Peli- ja pelaajatilastot ovat Jääkiekon SM-liiga Oy:n omaisuutta ([käyttöehdot](https://liiga.fi/fi/kayttoehdot)). Sovellusta ei saa tarjota julkisena palveluna ilman SM-liigan kirjallista lupaa.

## Features

- **Game overview** — final score, period-by-period results, shot/penalty/faceoff comparison bars
- **Period breakdown** — per-period charts for shots, faceoff win %, and more (Recharts)
- **Shot map** — interactive SVG rink with all shot events (goals, saves, misses, blocks), timeline playback, and hover tooltips
- **Player stats** — sortable table with goals, assists, TOI, xG, Corsi%, and other advanced metrics
- **Goalie stats** — save percentage, goals against, and workload
- **Power play / penalty kill** — special teams efficiency breakdown
- **Advanced metrics** — xG flow, Corsi/Fenwick charts, TOI distribution

All UI labels are in Finnish.

## Tech stack

- **React** + **Vite** (HMR in dev)
- **Tailwind CSS** — dark theme with slate palette
- **Recharts** — bar and line charts
- **Liiga API** — proxied via Vite dev server (`/api/*` → `https://liiga.fi`)

## Getting started

```bash
npm install
npm run dev      # dev server at http://localhost:5173
```

The Vite dev server proxies API requests to liiga.fi, so the app only works locally via `npm run dev`.

## Scripts

| Command             | Description                              |
|---------------------|------------------------------------------|
| `npm run dev`       | Start dev server with HMR               |
| `npm run build`     | Production build (outputs to `dist/`)    |
| `npm run lint`      | Run ESLint                               |
| `npm run preview`   | Preview the production build locally     |
