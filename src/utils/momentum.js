// Momentum curve: an estimate of the Wisehockey momentum graphic shown in MTV broadcasts.
//
// The real formula is not public. This model was fitted to the digitized broadcast curves of
// the four games played on 2026-12-29 (leave-one-game-out correlation ≈ 0.8). What the
// curves showed:
//  - The value is a trailing 5 minute window that restarts from zero every period.
//  - Shot volume matters more than shot quality: xG works best heavily compressed (xG^0.35).
//  - Power play time pushes the curve even without shots. It stands in for puck control,
//    which the API only reports as period totals. Adding those totals made the fit worse.
//
// Positive values = home team, negative = away team, range -100..100.

const WINDOW = 300 // seconds
const SHOT_ENTER = -8 // window edges relative to the shot (centre of each ramp)
const SHOT_EXIT = 288
const RAMP = 20 // seconds a shot takes to fade in / out

const W_XG = 5
const XG_EXPONENT = 0.35
const W_SHOT = 3.2
const BLOCKED_FACTOR = 0.5
const W_PP_SECOND = 0.13
const SCALE = 0.6
const SHAPE = 1.15

const SAMPLE_STEP = 4 // seconds

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const teamIdOf = (team) => Number(String(team?.teamId ?? '').split(':')[0])

// Periods that belong in the graph: regulation always, overtime only if it was played.
export function getMomentumPeriods(game) {
  const elapsed = game.gameTime || 0
  return (game.periods || [])
    .filter(p => p.endTime > p.startTime)
    .filter(p => p.category === 'NORMAL' || (p.category === 'OVERTIME' && elapsed > p.startTime))
    .map(p => ({ index: p.index, start: p.startTime, end: p.endTime }))
}

// Intervals with a real manpower advantage: [{ start, end, side }], side 1 = home, -1 = away.
// Coincidental penalties cancel out and 4-on-4 time splits a power play.
export function getPowerPlays(game) {
  const penalties = []
  for (const [team, side] of [[game.homeTeam, -1], [game.awayTeam, 1]]) {
    for (const p of team?.penaltyEvents || []) {
      // 10 and 20 minute misconducts don't leave the team short-handed
      if (p.penaltyMinutes === 10 || p.penaltyMinutes === 20) continue
      const start = p.penaltyBegintime
      const end = Math.min(p.penaltyEndtime, start + 300)
      if (end > start) penalties.push({ start, end, side })
    }
  }
  const edges = [...new Set(penalties.flatMap(p => [p.start, p.end]))].sort((a, b) => a - b)
  const result = []
  for (let i = 0; i < edges.length - 1; i++) {
    const [start, end] = [edges[i], edges[i + 1]]
    const net = penalties.reduce((sum, p) => sum + (p.start <= start && p.end >= end ? p.side : 0), 0)
    if (net === 0) continue
    const side = Math.sign(net)
    const last = result[result.length - 1]
    if (last && last.side === side && last.end === start) last.end = end
    else result.push({ start, end, side })
  }
  return result
}

// Counted goals: [{ time, side, event }]. Leaves out shootout winners (VL) and event types
// ending in 0 (e.g. VT0), which the API lists as goal events although the score doesn't change.
export function getGoals(game, periods) {
  const indexes = new Set(periods.map(p => p.index))
  return [[game.homeTeam, 1], [game.awayTeam, -1]].flatMap(([team, side]) =>
    (team?.goalEvents || [])
      .filter(e => indexes.has(e.period) && !(e.goalTypes || []).some(type => type === 'VL' || type.endsWith('0')))
      .map(event => ({ time: event.gameTime, side, event }))
  )
}

function shotWeight(shot) {
  const xg = shot.xg ?? shot.xG ?? 0
  const weight = W_XG * Math.pow(Math.max(xg, 0), XG_EXPONENT) + W_SHOT
  return shot.eventType === 'PLAYER_BLOCKED' ? weight * BLOCKED_FACTOR : weight
}

// 0 → 1 as the shot enters the window, back to 0 as it leaves
function shotPresence(age) {
  const enter = clamp((age - SHOT_ENTER) / RAMP + 0.5, 0, 1)
  const exit = clamp((age - SHOT_EXIT) / RAMP + 0.5, 0, 1)
  return enter - exit
}

// Returns one entry per period: { index, start, end, points: [{ t, v }] }.
// While a game is in progress the points stop at the current game time.
export function computeMomentum(shots, game) {
  const homeId = teamIdOf(game.homeTeam)
  const powerPlays = getPowerPlays(game)
  const elapsed = game.ended ? Infinity : game.gameTime || 0

  return getMomentumPeriods(game).map(period => {
    const periodShots = shots
      .filter(s => s.gameTime > period.start && s.gameTime <= period.end)
      .map(s => ({ time: s.gameTime, weight: shotWeight(s) * (s.shootingTeamId === homeId ? 1 : -1) }))

    // An overtime goal ends the game before the period runs out
    const end = Math.min(period.end, elapsed, game.ended ? Math.max(game.gameTime || 0, 3600) : Infinity)
    const points = []
    for (let t = period.start; t <= end; t = t === end ? Infinity : Math.min(t + SAMPLE_STEP, end)) {
      let z = 0
      for (const s of periodShots) z += s.weight * shotPresence(t - s.time)
      const from = Math.max(t - WINDOW, period.start)
      for (const pp of powerPlays) {
        z += pp.side * W_PP_SECOND * Math.max(0, Math.min(t, pp.end) - Math.max(from, pp.start))
      }
      points.push({ t, v: clamp(Math.sign(z) * SCALE * Math.pow(Math.abs(z), SHAPE), -100, 100) })
    }
    return { ...period, points }
  })
}
