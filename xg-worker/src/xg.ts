/**
 * Per-shot xG reconstruction (same algorithm as src/utils/statsHelpers.js
 * enrichShotsWithXG and src/utils/xgModel.js).
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Shot {
  shooterId: number;
  gameTime: number;
  shootingTeamId: number;
  eventType: string;
  shotX: number;
  shotY: number;
  rightTeam: number;
}

export interface PeriodPlayerStat {
  playerId: number;
  expectedGoalsPlayer: number;
}

export interface Period {
  teamId: string;
  periodPlayerStats?: PeriodPlayerStat[];
}

/** Seconds of puck control in one period, cumulative while the period is played. */
export interface PuckStat {
  periodNumber: number;
  homeTeamControlDuration?: number;
  awayTeamControlDuration?: number;
  contestedControlDuration?: number;
}

export interface StatsResponse {
  homeTeam?: Period[];
  awayTeam?: Period[];
  puckStats?: PuckStat[];
}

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

export function buildPlayerXGMap(homePeriods: Period[], awayPeriods: Period[]): Record<number, number> {
  const map: Record<number, number> = {};
  for (const period of [...homePeriods, ...awayPeriods]) {
    for (const ps of period.periodPlayerStats || []) {
      map[ps.playerId] = (map[ps.playerId] || 0) + (ps.expectedGoalsPlayer || 0);
    }
  }
  return map;
}

export interface XGResult {
  xgMap: Record<string, number>;
  confidenceMap: Record<string, number>;
}

export function enrichShotsWithXG(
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

