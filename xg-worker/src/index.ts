/**
 * Live xG worker — Cloudflare Worker with a 1-minute Cron Trigger and a D1 database.
 *
 * Cron (every minute): if a Liiga game is live, polls its stats + shotmap up to
 * three times per minute (every ~20 s), reconstructs per-shot xG by diffing the
 * cumulative per-player xG between polls, and stores the result in D1. Also logs
 * puck possession, which the API only has as running period totals.
 *
 * HTTP: GET /xg/{season}/{gameId} returns { gameId, season, lastUpdated, shots }
 * for the dashboard; GET /possession/{season}/{gameId} returns the possession log;
 * GET /health shows the cached schedule.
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

interface Timed<T> {
  data: T;
  at: number; // epoch s when the CDN fetched this copy; it can be tens of seconds old
}

async function fetchTimed<T>(url: string, budget: Budget): Promise<Timed<T> | null> {
  if (budget.left <= 0) return null;
  budget.used++;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const age = Number(res.headers.get("Age")) || 0;
    const at = Math.round(Date.now() / 1000) - age;
    return { data: (await res.json()) as T, at };
  } catch {
    return null;
  }
}

async function fetchJSON<T>(url: string, budget: Budget): Promise<T | null> {
  return (await fetchTimed<T>(url, budget))?.data ?? null;
}

interface ListGame {
  id: number;
  start: string;
  started?: boolean;
  ended?: boolean;
  gameTime?: number;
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

interface PollResult {
  changed: boolean; // xG state changed and needs saving
  possession: Possession | null;
}

/** Polls one game and updates its xG state in place. */
async function pollGame(season: string, gameId: number, state: GameState, budget: Budget): Promise<PollResult> {
  if (budget.left < 2) return { changed: false, possession: null };
  const [timedStats, shotsData] = await Promise.all([
    fetchTimed<StatsResponse>(`${LIIGA}/api/v2/games/stats/${season}/${gameId}`, budget),
    fetchJSON<Shot[]>(`${LIIGA}/api/v2/shotmap/${season}/${gameId}`, budget),
  ]);
  const stats = timedStats?.data;
  const possession = timedStats ? latestPossession(timedStats) : null;
  if (!stats || !shotsData) return { changed: false, possession };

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
  return { changed, possession };
}

// ---------------------------------------------------------------------------
// Puck possession log
// ---------------------------------------------------------------------------

interface Possession {
  period: number;
  home: number; // seconds of puck control so far in the period
  away: number;
  contested: number;
  at: number;
}

/** Possession in the period being played, or null before puck tracking starts. */
function latestPossession({ data, at }: Timed<StatsResponse>): Possession | null {
  let latest: Possession | null = null;
  for (const p of data.puckStats || []) {
    const home = p.homeTeamControlDuration || 0;
    const away = p.awayTeamControlDuration || 0;
    const contested = p.contestedControlDuration || 0;
    if (home + away + contested > 0 && p.periodNumber > (latest?.period ?? 0)) {
      latest = { period: p.periodNumber, home, away, contested, at };
    }
  }
  return latest;
}

/**
 * Appends one row per game. The totals are part of the primary key, so a poll
 * that brought nothing new is ignored. One statement for all games, because
 * D1 queries per run are limited too.
 *
 * The totals can't serve as a game clock (tracking may miss minutes of a
 * period), so the clock is stored next to them with its own sampling time.
 */
async function logPossession(
  env: Env, season: string, rows: { id: number; possession: Possession }[], clock: Timed<ListGame[]> | null,
) {
  if (rows.length === 0) return;
  const gameTimes = new Map(clock?.data.map((g) => [g.id, g.gameTime ?? null]));
  const params: (string | number | null)[] = [season];
  const values = rows.map(({ id, possession: p }) => {
    const row = [id, p.period, p.home, p.away, p.contested, p.at, gameTimes.get(id) ?? null, clock?.at ?? null];
    return `(?1, ${row.map((v) => `?${params.push(v)}`).join(", ")})`;
  });
  await env.DB.prepare(
    `INSERT OR IGNORE INTO game_possession
       (season, game_id, period, home, away, contested, sampled_at, game_time, clock_at)
     VALUES ${values.join(", ")}`,
  ).bind(...params).run();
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

  // Up to 3 polls (every ~20 s) per minute, fewer if many games share the budget.
  // A poll takes two requests per game plus one for the game clocks.
  const polls = Math.max(1, Math.min(3, Math.floor(budget.left / (2 * active.length + 1))));
  const states = await loadStates(env, season, active);

  for (let i = 0; i < polls; i++) {
    if (i > 0) {
      const wait = started + i * POLL_SPACING_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }
    const [results, clock] = await Promise.all([
      Promise.all(active.map(async (id) => ({ id, ...await pollGame(season, id, states.get(id)!, budget) }))),
      schedule.tournament && schedule.week
        ? fetchTimed<ListGame[]>(weekUrl(season, schedule.tournament, schedule.week), budget)
        : null,
    ]);
    const writes = results.filter((r) => r.changed).map((r) => saveStatement(env, season, r.id, states.get(r.id)!));
    if (writes.length > 0) await env.DB.batch(writes);
    // Kept apart from the xG writes so that a failure here can't lose them
    try {
      await logPossession(env, season, results.flatMap(({ id, possession }) => possession ? [{ id, possession }] : []), clock);
    } catch (e) {
      console.error("Saving possession failed:", e);
    }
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

  const p = url.pathname.match(/^\/possession\/(\d{4})\/(\d+)$/);
  if (p) {
    const { results } = await env.DB.prepare(
      `SELECT period, home, away, contested, sampled_at AS sampledAt, game_time AS gameTime, clock_at AS clockAt
       FROM game_possession WHERE season = ?1 AND game_id = ?2 ORDER BY sampled_at`,
    ).bind(p[1], Number(p[2])).all();
    if (results.length === 0) return json({ error: "No data" }, 404, 15);
    return json({ gameId: Number(p[2]), season: p[1], snapshots: results }, 200, 15);
  }

  return json({ error: "Not found" }, 404);
}

export default {
  fetch: handleRequest,
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(run(env));
  },
} satisfies ExportedHandler<Env>;
