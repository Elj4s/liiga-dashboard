/**
 * Live xG worker — Cloudflare Worker with a 1-minute Cron Trigger and a D1 database.
 *
 * Cron (every minute): if a Liiga game is live, polls its stats + shotmap up to
 * three times per minute (every ~20 s), reconstructs per-shot xG by diffing the
 * cumulative per-player xG between polls, and stores the result in D1.
 *
 * HTTP: GET /xg/{season}/{gameId} returns { gameId, season, lastUpdated, shots }
 * for the dashboard; GET /health shows the cached schedule.
 *
 * Built to stay inside the Workers Free plan: ≤ 45 outgoing requests and very
 * little CPU per run, and between games each run exits after one D1 read.
 */

import { buildPlayerXGMap, enrichShotsWithXG, type Shot, type StatsResponse } from "./xg";

export interface Env {
  DB: D1Database;
  /** Optional override, e.g. "2027". Defaults to the season derived from the date. */
  SEASON?: string;
}

const LIIGA = "https://liiga.fi";
const TZ = "Europe/Helsinki";

const SUBREQUEST_BUDGET = 45; // Free plan allows 50 per invocation; keep headroom
const GAME_WINDOW_MS = 4 * 60 * 60 * 1000; // a game never lasts longer than 4h
const SCHEDULE_RESEARCH_MS = 3 * 60 * 60 * 1000; // re-find today's week every 3h
const STATUS_REFRESH_MS = 5 * 60 * 1000; // refresh started/ended flags every 5 min
const POLL_SPACING_MS = 20_000;
const FIRST_HOUR = 12; // earliest Finnish hour any game is live
const OFF_SEASON_MONTHS = [6, 7, 8]; // June–August: no Liiga games

// ---------------------------------------------------------------------------
// Time & season helpers
// ---------------------------------------------------------------------------

/** Current date (YYYY-MM-DD), month (1–12) and hour (0–23) in Finnish time. */
function helsinki(at: Date | number = Date.now()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(at)).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    month: Number(parts.month),
    hour: Number(parts.hour),
  };
}

/** Liiga seasons are named by the year they end in: Sept 2026 → "2027". */
function currentSeason(env: Env): string {
  if (env.SEASON) return env.SEASON;
  const { date, month } = helsinki();
  const year = Number(date.slice(0, 4));
  return String(month >= 9 ? year + 1 : year);
}

function tournamentsFor(month: number): string[] {
  if (month === 3) return ["runkosarja", "playoffs"];
  if (month === 4 || month === 5) return ["playoffs", "finaali"];
  return ["runkosarja"];
}

// ---------------------------------------------------------------------------
// Liiga API (counts every outgoing request against the per-run budget)
// ---------------------------------------------------------------------------

class Budget {
  used = 0;
  get left() { return SUBREQUEST_BUDGET - this.used; }
}

async function fetchJSON<T>(url: string, budget: Budget): Promise<T | null> {
  if (budget.left <= 0) return null;
  budget.used++;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

interface ListGame {
  id: number;
  start: string;
  started?: boolean;
  ended?: boolean;
}

interface ScheduledGame {
  id: number;
  start: number; // epoch ms
  ended: boolean;
}

interface Schedule {
  date: string; // Helsinki date this schedule is for
  season: string;
  tournament: string | null;
  week: number | null;
  games: ScheduledGame[];
  searchedAt: number;
  statusAt: number;
}

function weekUrl(season: string, tournament: string, week: number) {
  return `${LIIGA}/api/v2/games?tournament=${tournament}&season=${season}&week=${week}`;
}

function toScheduled(games: ListGame[], today: string): ScheduledGame[] {
  return games
    .filter((g) => g.start && helsinki(Date.parse(g.start)).date === today)
    .map((g) => ({ id: g.id, start: Date.parse(g.start), ended: g.ended === true }));
}

/**
 * Week numbers only count weeks that have games (breaks are skipped), so they
 * can't be computed from the date. Binary-search weeks 1–40 instead: each
 * week's list is ~50 KB, whereas the full-season list is ~2.4 MB — too much
 * CPU for the Free plan to parse.
 */
async function findTodaysWeek(
  season: string, tournament: string, today: string, budget: Budget,
): Promise<{ week: number; games: ScheduledGame[] } | null> {
  let lo = 1, hi = 40;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const games = await fetchJSON<ListGame[]>(weekUrl(season, tournament, mid), budget);
    if (games === null) return null; // request failed or out of budget
    if (games.length === 0) { hi = mid - 1; continue; } // past the last week
    const dates = games.map((g) => helsinki(Date.parse(g.start)).date).sort();
    if (today < dates[0]) hi = mid - 1;
    else if (today > dates[dates.length - 1]) lo = mid + 1;
    else return { week: mid, games: toScheduled(games, today) };
  }
  return null;
}

async function loadSchedule(env: Env): Promise<Schedule | null> {
  const row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'schedule'").first<{ value: string }>();
  return row ? JSON.parse(row.value) as Schedule : null;
}

async function saveSchedule(env: Env, s: Schedule) {
  await env.DB.prepare(
    "INSERT INTO meta (key, value) VALUES ('schedule', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).bind(JSON.stringify(s)).run();
}

/** Returns today's schedule, re-searching or refreshing game status when stale. */
async function getSchedule(env: Env, season: string, budget: Budget): Promise<Schedule> {
  const now = Date.now();
  const { date: today, month } = helsinki(now);
  let s = await loadSchedule(env);

  const needsSearch = !s || s.date !== today || s.season !== season ||
    (s.games.length === 0 && now - s.searchedAt > SCHEDULE_RESEARCH_MS);

  if (needsSearch) {
    s = { date: today, season, tournament: null, week: null, games: [], searchedAt: now, statusAt: now };
    for (const t of tournamentsFor(month)) {
      const found = await findTodaysWeek(season, t, today, budget);
      if (found && found.games.length > 0) {
        s = { ...s, tournament: t, week: found.week, games: found.games };
        break;
      }
    }
    await saveSchedule(env, s);
    console.log(`Schedule for ${today}: ${s.games.length} game(s)`);
    return s;
  }

  // Refresh ended flags while games are in their window
  const inWindow = s!.games.some((g) => !g.ended && now >= g.start && now < g.start + GAME_WINDOW_MS);
  if (inWindow && s!.tournament && s!.week && now - s!.statusAt > STATUS_REFRESH_MS) {
    const games = await fetchJSON<ListGame[]>(weekUrl(season, s!.tournament, s!.week), budget);
    if (games) {
      const ended = new Set(games.filter((g) => g.ended === true).map((g) => g.id));
      s = { ...s!, statusAt: now, games: s!.games.map((g) => ({ ...g, ended: g.ended || ended.has(g.id) })) };
      await saveSchedule(env, s);
    }
  }
  return s!;
}

// ---------------------------------------------------------------------------
// Per-game xG state in D1
// ---------------------------------------------------------------------------

interface GameState {
  playerXG: Record<number, number>;
  xgMap: Record<string, number>;
  confidenceMap: Record<string, number>;
}

type ShotsJson = Record<string, { xG: number; confidence: number | null }>;

async function loadStates(env: Env, season: string, ids: number[]): Promise<Map<number, GameState>> {
  const states = new Map<number, GameState>();
  for (const id of ids) states.set(id, { playerXG: {}, xgMap: {}, confidenceMap: {} });

  const placeholders = ids.map((_, i) => `?${i + 2}`).join(",");
  const { results } = await env.DB.prepare(
    `SELECT game_id, player_xg, shots FROM game_xg WHERE season = ?1 AND game_id IN (${placeholders})`,
  ).bind(season, ...ids).all<{ game_id: number; player_xg: string; shots: string }>();

  for (const row of results) {
    const state = states.get(row.game_id)!;
    state.playerXG = JSON.parse(row.player_xg);
    for (const [key, v] of Object.entries(JSON.parse(row.shots) as ShotsJson)) {
      state.xgMap[key] = v.xG;
      if (v.confidence != null) state.confidenceMap[key] = v.confidence;
    }
  }
  return states;
}

function saveStatement(env: Env, season: string, gameId: number, s: GameState) {
  const shots: ShotsJson = {};
  for (const [key, xG] of Object.entries(s.xgMap)) {
    shots[key] = { xG, confidence: s.confidenceMap[key] ?? null };
  }
  return env.DB.prepare(
    `INSERT INTO game_xg (season, game_id, player_xg, shots, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(season, game_id) DO UPDATE SET
       player_xg = excluded.player_xg, shots = excluded.shots, updated_at = excluded.updated_at`,
  ).bind(season, gameId, JSON.stringify(s.playerXG), JSON.stringify(shots), new Date().toISOString());
}

/** Polls one game; returns true when its state changed and needs saving. */
async function pollGame(season: string, gameId: number, state: GameState, budget: Budget): Promise<boolean> {
  if (budget.left < 2) return false;
  const [stats, shotsData] = await Promise.all([
    fetchJSON<StatsResponse>(`${LIIGA}/api/v2/games/stats/${season}/${gameId}`, budget),
    fetchJSON<Shot[]>(`${LIIGA}/api/v2/shotmap/${season}/${gameId}`, budget),
  ]);
  if (!stats || !shotsData) return false;

  const shots = shotsData.sort((a, b) => a.gameTime - b.gameTime);
  const currentPlayerXG = buildPlayerXGMap(stats.homeTeam || [], stats.awayTeam || []);
  const { xgMap, confidenceMap } = enrichShotsWithXG(
    state.xgMap, state.confidenceMap, state.playerXG, currentPlayerXG, [], shots,
  );

  const changed = Object.keys(xgMap).length !== Object.keys(state.xgMap).length ||
    JSON.stringify(currentPlayerXG) !== JSON.stringify(state.playerXG);
  state.playerXG = currentPlayerXG;
  state.xgMap = xgMap;
  state.confidenceMap = confidenceMap;
  return changed;
}

// ---------------------------------------------------------------------------
// Cron run
// ---------------------------------------------------------------------------

async function run(env: Env) {
  const started = Date.now();
  const { month, hour } = helsinki(started);
  if (OFF_SEASON_MONTHS.includes(month) || hour < FIRST_HOUR) return;

  const season = currentSeason(env);
  const budget = new Budget();
  const schedule = await getSchedule(env, season, budget);

  const now = Date.now();
  const active = schedule.games
    .filter((g) => !g.ended && now >= g.start && now < g.start + GAME_WINDOW_MS)
    .map((g) => g.id);
  if (active.length === 0) return;

  // Up to 3 polls (every ~20 s) per minute, fewer if many games share the budget
  const polls = Math.max(1, Math.min(3, Math.floor(budget.left / (2 * active.length))));
  const states = await loadStates(env, season, active);

  for (let i = 0; i < polls; i++) {
    if (i > 0) {
      const wait = started + i * POLL_SPACING_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
    const results = await Promise.all(
      active.map(async (id) => ({ id, changed: await pollGame(season, id, states.get(id)!, budget) })),
    );
    const writes = results.filter((r) => r.changed).map((r) => saveStatement(env, season, r.id, states.get(r.id)!));
    if (writes.length > 0) await env.DB.batch(writes);
    console.log(`Poll ${i + 1}/${polls}: ${active.length} game(s), ${writes.length} updated`);
  }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const CORS = { "Access-Control-Allow-Origin": "*" };

function json(body: unknown, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      "Content-Type": "application/json",
      "Cache-Control": maxAge > 0 ? `public, max-age=${maxAge}` : "no-store",
    },
  });
}

async function handleRequest(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  if (url.pathname === "/health") {
    return json({ status: "ok", season: currentSeason(env), schedule: await loadSchedule(env) });
  }

  const m = url.pathname.match(/^\/xg\/(\d{4})\/(\d+)$/);
  if (m) {
    const row = await env.DB.prepare(
      "SELECT shots, updated_at FROM game_xg WHERE season = ?1 AND game_id = ?2",
    ).bind(m[1], Number(m[2])).first<{ shots: string; updated_at: string }>();
    if (!row) return json({ error: "No data" }, 404, 15);
    return json({
      gameId: Number(m[2]),
      season: m[1],
      lastUpdated: row.updated_at,
      shots: JSON.parse(row.shots),
    }, 200, 15);
  }

  return json({ error: "Not found" }, 404);
}

export default {
  fetch: handleRequest,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(run(env));
  },
} satisfies ExportedHandler<Env>;
