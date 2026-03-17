// Positional xG model for smart distribution of batched shots and historical game estimation.
//
// Logistic regression: logit(xG) = β0 + β1*distance + β2*|lateralOffset|
// Calibrated to: blue line center (~19m, 0m offset) ≈ 0.04,
//                blue line corner (~22m, 10m offset) ≈ 0.02,
//                crease center (~2m, 0m offset) ≈ 0.35
//
// Uses lateral offset (|dy| from goal center) instead of atan2 angle to avoid
// blow-up when dx is very small (close shots from the side).
//
// API coordinate space: X 0–994, Y 0–497 (60m × 30m European rink)
// Goal lines at 4m from end boards.

const RINK_LENGTH = 60 // meters
const RINK_WIDTH = 30
const SHOT_X_MAX = 994
const SHOT_Y_MAX = 497
const GOAL_LINE_X = 4 // meters from end boards

// Logistic model coefficients
const B0 = -0.318
const B1 = -0.1506 // distance coefficient
const B2 = -0.0261 // lateral offset coefficient (meters from goal center)

// Event type multipliers — blocked shots have lower xG
const EVENT_MULTIPLIER = {
  GOAL: 1.0,
  GOALIE_BLOCKED: 1.0,
  MISSED: 1.0,
  PLAYER_BLOCKED: 0.5,
}

function sigmoid(z) {
  return 1 / (1 + Math.exp(-z))
}

// Estimate raw positional xG for a single shot.
// shot must have: shotX, shotY, shootingTeamId, eventType
// rightTeam: the team ID attacking the right goal
export function estimatePositionalXG(shot, rightTeam) {
  // Convert API coords to meters
  const xMeters = (shot.shotX / SHOT_X_MAX) * RINK_LENGTH
  const yMeters = (shot.shotY / SHOT_Y_MAX) * RINK_WIDTH

  // Determine which goal the shooter is aiming at
  // rightTeam = team whose GOAL is on the right in raw API coords → they attack LEFT
  // So if shooter is rightTeam, target goal is on the LEFT (x ≈ 0 → GOAL_LINE_X)
  // If shooter is NOT rightTeam, target goal is on the RIGHT (x ≈ 994 → RINK_LENGTH - GOAL_LINE_X)
  const goalX = shot.shootingTeamId === rightTeam
    ? GOAL_LINE_X
    : (RINK_LENGTH - GOAL_LINE_X)
  const goalY = RINK_WIDTH / 2 // center of ice

  // Distance to goal center
  const dx = Math.abs(xMeters - goalX)
  const dy = yMeters - goalY
  const distance = Math.sqrt(dx * dx + dy * dy)

  // Lateral offset from goal center (meters)
  const lateralOffset = Math.abs(dy)

  // Logistic model
  const logit = B0 + B1 * distance + B2 * lateralOffset
  let xG = sigmoid(logit)

  // Apply event type modifier
  const multiplier = EVENT_MULTIPLIER[shot.eventType] ?? 1.0
  xG *= multiplier

  return Math.max(xG, 0.001) // floor at 0.001 to avoid zero weights
}

// Distribute an xG delta proportionally among a batch of shots using positional weights.
// shots: array of shot objects (all from the same player in the same batch)
// delta: the total xG delta to distribute
// rightTeam: team ID attacking right
// Returns: { "shooterId:gameTime": xG } map
export function distributeXGByPosition(shots, delta, rightTeam) {
  if (shots.length === 0 || delta <= 0) return {}

  // Single shot — no need for weighting
  if (shots.length === 1) {
    const s = shots[0]
    return { [`${s.shooterId}:${s.gameTime}`]: delta }
  }

  // Calculate positional weights
  const weights = shots.map(s => estimatePositionalXG(s, rightTeam))
  const totalWeight = weights.reduce((sum, w) => sum + w, 0)

  const result = {}
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i]
    result[`${s.shooterId}:${s.gameTime}`] = delta * (weights[i] / totalWeight)
  }
  return result
}

// For completed games: estimate per-shot xG using the positional model directly.
// The API's expectedGoalsPlayer field undercounts significantly vs what Liiga.fi displays,
// so we use raw model estimates instead of scaling to unreliable API totals.
// shots: full shot array with shotX, shotY, shooterId, shootingTeamId, eventType, rightTeam
// Returns: enriched shots array with xG and xGConfidence fields
export function estimateGameXG(shots) {
  if (!shots.length) return shots

  return shots.map(s => {
    const xG = estimatePositionalXG(s, s.rightTeam)
    return {
      ...s,
      xG,
      xGConfidence: 0.3, // model estimate
    }
  })
}
