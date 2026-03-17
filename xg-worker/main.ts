/**
 * Deno Deploy xG Polling Service
 *
 * Polls the Liiga API every 20 seconds during active games, computes per-shot
 * xG by diffing consecutive snapshots, and pushes the results as JSON to
 * GitHub Pages every 2 minutes.
 *
 * Environment variables:
 *   GITHUB_TOKEN — fine-grained PAT with contents:write on the repo
 *   GITHUB_REPO — e.g. "Elj4s/liiga-dashboard"
 *   SEASON      — e.g. "2026" (defaults to current year)
 */

const LIIGA = "https://liiga.fi";
const GITHUB_API = "https://api.github.com";
const GITHUB_REPO = Deno.env.get("GITHUB_REPO") || "Elj4s/liiga-dashboard";
const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN") || "";
const SEASON = Deno.env.get("SEASON") || "2026";
const PAGES_BRANCH = "gh-pages";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Shot {
  shooterId: number;
  gameTime: number;
  shootingTeamId: number;
  eventType: string;
  shotX: number;
  shotY: number;
  rightTeam: number;
}

interface PeriodPlayerStat {
  playerId: number;
  expectedGoalsPlayer: number;
}

interface Period {
  teamId: string;
  periodPlayerStats?: PeriodPlayerStat[];
}

interface StatsResponse {
  homeTeam?: Period[];
  awayTeam?: Period[];
}

interface Game {
  id: number;
  start: string;
  started: boolean;
  ended: boolean;
}

// ---------------------------------------------------------------------------
// Deno KV
// ---------------------------------------------------------------------------

const kv = await Deno.openKv();

// ---------------------------------------------------------------------------
// Positional xG model (same as src/utils/xgModel.js)
// ---------------------------------------------------------------------------

const RINK_LENGTH = 60;
const RINK_WIDTH = 30;
const GOAL_LINE_X = 4;
const XG_B0 = -0.318;
const XG_B1 = -0.1506;
const XG_B2 = -0.0261; // lateral offset coefficient

const EVENT_MULTIPLIER: Record<string, number> = {
  GOAL: 1.0,
  GOALIE_BLOCKED: 1.0,
  MISSED: 1.0,
  PLAYER_BLOCKED: 0.5,
};

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

function estimatePositionalXG(shot: Shot, rightTeam: number): number {
  const xMeters = (shot.shotX / 994) * RINK_LENGTH;
  const yMeters = (shot.shotY / 497) * RINK_WIDTH;

  // rightTeam = team whose GOAL is on the right → they attack LEFT
  const goalX = shot.shootingTeamId === rightTeam
    ? GOAL_LINE_X
    : (RINK_LENGTH - GOAL_LINE_X);
  const goalY = RINK_WIDTH / 2;

  const dx = Math.abs(xMeters - goalX);
  const dy = yMeters - goalY;
  const distance = Math.sqrt(dx * dx + dy * dy);
  const lateralOffset = Math.abs(dy);

  const logit = XG_B0 + XG_B1 * distance + XG_B2 * lateralOffset;
  let xG = sigmoid(logit);

  const multiplier = EVENT_MULTIPLIER[shot.eventType] ?? 1.0;
  xG *= multiplier;

  return Math.max(xG, 0.001);
}

function distributeXGByPosition(
  shots: Shot[],
  delta: number,
  rightTeam: number,
): Record<string, number> {
  if (shots.length === 0 || delta <= 0) return {};
  if (shots.length === 1) {
    const s = shots[0];
    return { [`${s.shooterId}:${s.gameTime}`]: delta };
  }

  const weights = shots.map((s) => estimatePositionalXG(s, rightTeam));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  const result: Record<string, number> = {};
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    result[`${s.shooterId}:${s.gameTime}`] = delta * (weights[i] / totalWeight);
  }
  return result;
}

// ---------------------------------------------------------------------------
// xG diff algorithm (same logic as statsHelpers.js enrichShotsWithXG)
// ---------------------------------------------------------------------------

function buildPlayerXGMap(homePeriods: Period[], awayPeriods: Period[]): Record<number, number> {
  const map: Record<number, number> = {};
  for (const period of [...homePeriods, ...awayPeriods]) {
    for (const ps of period.periodPlayerStats || []) {
      map[ps.playerId] = (map[ps.playerId] || 0) + (ps.expectedGoalsPlayer || 0);
    }
  }
  return map;
}

interface XGResult {
  xgMap: Record<string, number>;
  confidenceMap: Record<string, number>;
}

function enrichShotsWithXG(
  prevXGMap: Record<string, number>,
  prevConfidenceMap: Record<string, number>,
  prevPlayerXG: Record<number, number>,
  currentPlayerXG: Record<number, number>,
  prevShots: Shot[],
  currentShots: Shot[],
): XGResult {
  const prevKeys = new Set(prevShots.map((s) => `${s.shooterId}:${s.gameTime}`));

  // Carry over already-computed values
  const shotXGMap: Record<string, number> = { ...prevXGMap };
  const confidenceMap: Record<string, number> = { ...prevConfidenceMap };

  // Find shots that still need xG — either new or previously null (API lag)
  const newByShooter: Record<number, string[]> = {};
  for (const shot of currentShots) {
    const key = `${shot.shooterId}:${shot.gameTime}`;
    if (shotXGMap[key] == null) {
      if (!newByShooter[shot.shooterId]) newByShooter[shot.shooterId] = [];
      newByShooter[shot.shooterId].push(key);
    }
  }

  // Build key→shot lookup for positional model
  const shotByKey: Record<string, Shot> = {};
  for (const shot of currentShots) {
    shotByKey[`${shot.shooterId}:${shot.gameTime}`] = shot;
  }

  // Compute per-shot xG from player delta using positional weighting
  for (const [playerIdStr, keys] of Object.entries(newByShooter)) {
    const playerId = Number(playerIdStr);
    const prev = prevPlayerXG[playerId] || 0;
    const curr = currentPlayerXG[playerId] || 0;
    const delta = curr - prev;
    if (delta > 0 && keys.length > 0) {
      const confidence = 1 / keys.length;
      const batchShots = keys.map((k) => shotByKey[k]);
      // Use per-batch rightTeam (teams switch sides between periods)
      const rightTeam = batchShots[0]?.rightTeam;
      const distributed = distributeXGByPosition(batchShots, delta, rightTeam);
      for (const key of keys) {
        shotXGMap[key] = distributed[key] ?? (delta / keys.length);
        confidenceMap[key] = confidence;
      }
    }
  }

  return { xgMap: shotXGMap, confidenceMap };
}

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

async function fetchJSON<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchTodayGames(): Promise<Game[]> {
  // Try runkosarja first, then playoffs
  for (const tournament of ["runkosarja", "playoffs", "finaali"]) {
    const games = await fetchJSON<Game[]>(
      `${LIIGA}/api/v2/games?tournament=${tournament}&season=${SEASON}`,
    );
    if (!games) continue;

    const today = new Date().toISOString().slice(0, 10);
    const todayGames = games.filter((g) => g.start?.startsWith(today));
    if (todayGames.length > 0) return todayGames;
  }
  return [];
}

// ---------------------------------------------------------------------------
// Poll a single game
// ---------------------------------------------------------------------------

async function pollGame(gameId: number): Promise<boolean> {
  const [statsData, shotsData] = await Promise.all([
    fetchJSON<StatsResponse>(`${LIIGA}/api/v2/games/stats/${SEASON}/${gameId}`),
    fetchJSON<Shot[]>(`${LIIGA}/api/v2/shotmap/${SEASON}/${gameId}`),
  ]);

  if (!statsData || !shotsData) return false;

  const shots = shotsData.sort((a, b) => a.gameTime - b.gameTime);
  const homePeriods = statsData.homeTeam || [];
  const awayPeriods = statsData.awayTeam || [];
  const currentPlayerXG = buildPlayerXGMap(homePeriods, awayPeriods);

  // Load previous state from KV
  const prevShotsEntry = await kv.get<Shot[]>(["prev-shots", SEASON, gameId]);
  const prevPlayerXGEntry = await kv.get<Record<number, number>>(["prev-xg", SEASON, gameId]);
  const prevXGMapEntry = await kv.get<Record<string, number>>(["xg-map", SEASON, gameId]);
  const prevConfidenceEntry = await kv.get<Record<string, number>>(["confidence-map", SEASON, gameId]);

  const prevShots = prevShotsEntry.value || [];
  const prevPlayerXG = prevPlayerXGEntry.value || {};
  const prevXGMap = prevXGMapEntry.value || {};
  const prevConfidenceMap = prevConfidenceEntry.value || {};

  // Compute enriched xG map with confidence
  const { xgMap, confidenceMap } = enrichShotsWithXG(prevXGMap, prevConfidenceMap, prevPlayerXG, currentPlayerXG, prevShots, shots);

  // Check if anything changed
  const hasNewData = Object.keys(xgMap).length > Object.keys(prevXGMap).length;

  // Store current state in KV
  await kv.atomic()
    .set(["prev-shots", SEASON, gameId], shots)
    .set(["prev-xg", SEASON, gameId], currentPlayerXG)
    .set(["xg-map", SEASON, gameId], xgMap)
    .set(["confidence-map", SEASON, gameId], confidenceMap)
    .commit();

  if (hasNewData) {
    await kv.set(["dirty", SEASON, gameId], true);
  }

  return hasNewData;
}

// ---------------------------------------------------------------------------
// Push xG data to GitHub Pages
// ---------------------------------------------------------------------------

async function pushToGitHub(gameId: number): Promise<boolean> {
  if (!GITHUB_TOKEN) {
    console.error("GITHUB_TOKEN not set, skipping push");
    return false;
  }

  const xgMapEntry = await kv.get<Record<string, number>>(["xg-map", SEASON, gameId]);
  const confidenceEntry = await kv.get<Record<string, number>>(["confidence-map", SEASON, gameId]);
  const xgMap = xgMapEntry.value;
  const confidenceMap = confidenceEntry.value || {};
  if (!xgMap || Object.keys(xgMap).length === 0) return false;

  // Build combined map: { "shooterId:gameTime": { xG, confidence } }
  const shotsData: Record<string, { xG: number; confidence: number | null }> = {};
  for (const [key, xG] of Object.entries(xgMap)) {
    shotsData[key] = { xG, confidence: confidenceMap[key] ?? null };
  }

  const filePath = `data/xg/${SEASON}/${gameId}.json`;
  const content = JSON.stringify({
    lastUpdated: new Date().toISOString(),
    gameId,
    season: SEASON,
    shots: shotsData,
  }, null, 2);

  const contentBase64 = btoa(unescape(encodeURIComponent(content)));

  // Get current file SHA (needed for updates)
  const existingRes = await fetch(
    `${GITHUB_API}/repos/${GITHUB_REPO}/contents/${filePath}?ref=${PAGES_BRANCH}`,
    { headers: { Authorization: `Bearer ${GITHUB_TOKEN}` } },
  );
  let sha: string | undefined;
  if (existingRes.ok) {
    const existing = await existingRes.json();
    sha = existing.sha;
  }

  // Put file
  const body: Record<string, unknown> = {
    message: `xG data: game ${gameId} (${new Date().toISOString()})`,
    content: contentBase64,
    branch: PAGES_BRANCH,
  };
  if (sha) body.sha = sha;

  const putRes = await fetch(
    `${GITHUB_API}/repos/${GITHUB_REPO}/contents/${filePath}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );

  if (putRes.ok) {
    await kv.delete(["dirty", SEASON, gameId]);
    console.log(`Pushed xG for game ${gameId}`);
    return true;
  } else {
    const errText = await putRes.text();
    console.error(`Failed to push game ${gameId}: ${putRes.status} ${errText}`);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Active game tracking
// ---------------------------------------------------------------------------

let cachedGames: Game[] = [];
let gamesCacheTime = 0;
const GAMES_CACHE_TTL = 5 * 60 * 1000; // 5 min

async function getActiveGames(): Promise<Game[]> {
  const now = Date.now();
  if (now - gamesCacheTime < GAMES_CACHE_TTL && cachedGames.length > 0) {
    return cachedGames;
  }

  const games = await fetchTodayGames();
  cachedGames = games;
  gamesCacheTime = now;

  // Filter to games that have started but not ended
  return games.filter((g) => g.started && !g.ended);
}

// ---------------------------------------------------------------------------
// Cron: poll every 20 seconds
// ---------------------------------------------------------------------------

Deno.cron("poll-xg", "* * * * *", async () => {
  // Deno.cron minimum is 1 minute. We run 3 polls per minute (at 0s, 20s, 40s).
  for (let i = 0; i < 3; i++) {
    const activeGames = await getActiveGames();

    if (activeGames.length === 0) {
      if (i === 0) console.log("No active games right now");
      return; // No point polling more within this minute
    }

    console.log(`Poll ${i + 1}/3: ${activeGames.length} active game(s)`);

    for (const game of activeGames) {
      try {
        const changed = await pollGame(game.id);
        if (changed) {
          console.log(`Game ${game.id}: new xG data`);
        }
      } catch (err) {
        console.error(`Error polling game ${game.id}:`, err);
      }
    }

    // Wait 20s before next poll (skip wait on last iteration)
    if (i < 2) {
      await new Promise((r) => setTimeout(r, 20_000));
    }
  }
});

// ---------------------------------------------------------------------------
// Cron: push to GitHub every 2 minutes
// ---------------------------------------------------------------------------

Deno.cron("push-xg", "*/2 * * * *", async () => {
  // Find all dirty games
  const iter = kv.list<boolean>({ prefix: ["dirty", SEASON] });
  const dirtyGameIds: number[] = [];

  for await (const entry of iter) {
    if (entry.value) {
      const gameId = entry.key[2] as number;
      dirtyGameIds.push(gameId);
    }
  }

  if (dirtyGameIds.length === 0) return;

  console.log(`Pushing xG data for ${dirtyGameIds.length} game(s)`);

  for (const gameId of dirtyGameIds) {
    try {
      await pushToGitHub(gameId);
    } catch (err) {
      console.error(`Error pushing game ${gameId}:`, err);
    }
  }
});

// ---------------------------------------------------------------------------
// HTTP handler (required by Deno Deploy, also useful for health checks)
// ---------------------------------------------------------------------------

Deno.serve({ port: 8000 }, async (req: Request) => {
  const url = new URL(req.url);

  if (url.pathname === "/health") {
    return new Response(JSON.stringify({ status: "ok", season: SEASON }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Return xG data for a specific game (useful for debugging)
  if (url.pathname.startsWith("/xg/")) {
    const gameId = Number(url.pathname.split("/")[2]);
    if (isNaN(gameId)) {
      return new Response("Invalid game ID", { status: 400 });
    }
    const entry = await kv.get<Record<string, number>>(["xg-map", SEASON, gameId]);
    const confEntry = await kv.get<Record<string, number>>(["confidence-map", SEASON, gameId]);
    if (!entry.value) {
      return new Response("No data", { status: 404 });
    }
    return new Response(JSON.stringify({
      gameId,
      season: SEASON,
      shots: entry.value,
      confidence: confEntry.value || {},
    }, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  return new Response("Liiga xG Worker", { status: 200 });
});
