import { distributeXGByPosition, estimatePositionalXG, MODELED_CONFIDENCE } from './xgModel'

// Aggregate player stats across all periods into a single object per player
export function aggregatePlayerStats(periods) {
  const playerMap = {}

  for (const period of periods) {
    for (const playerStat of period.periodPlayerStats || []) {
      const id = playerStat.playerId
      if (!playerMap[id]) {
        playerMap[id] = {
          playerId: playerStat.playerId,
          jerseyId: playerStat.jerseyId,
          teamId: period.teamId,
          goals: 0,
          assists: 0,
          points: 0,
          plusminus: 0,
          shots: 0,
          blockedShots: 0,
          penaltyMinutes: 0,
          powerplayGoals: 0,
          shortHandedGoals: 0,
          faceoffsTotal: 0,
          faceoffsWon: 0,
          corsiFor: 0,
          corsiAgainst: 0,
          timeofice: 0,
          expectedGoalsPlayer: 0,
          expectedGoalsTeam: 0,
          expectedGoalsAgainst: 0,
          totalPasses: 0,
          successfulPasses: 0,
          passesUnderPressure: 0,
          successfulPassesUnderPressure: 0,
          passesUnderHighPressure: 0,
          successfulPassesUnderHighPressure: 0,
          distance: 0,
        }
      }
      const p = playerStat.period
      const s = playerMap[id]
      s.goals += p.goals || 0
      s.assists += p.assists || 0
      s.points += p.points || 0
      s.plusminus += p.plusminus || 0
      s.shots += p.shots || 0
      s.blockedShots += p.blockedShots || 0
      s.penaltyMinutes += p.penaltyminutes || 0
      s.powerplayGoals += p.powerplayGoals || 0
      s.shortHandedGoals += p.shortHandedGoals || 0
      s.faceoffsTotal += p.faceoffsTotal || 0
      s.faceoffsWon += p.faceoffsWon || 0
      s.corsiFor += p.corsiFor || 0
      s.corsiAgainst += p.corsiAgainst || 0
      s.timeofice += p.timeofice || 0
      s.expectedGoalsPlayer += playerStat.expectedGoalsPlayer || 0
      s.expectedGoalsTeam += playerStat.expectedGoalsTeam || 0
      s.expectedGoalsAgainst += playerStat.expectedGoalsAgainst || 0
      s.totalPasses += playerStat.totalPasses || 0
      s.successfulPasses += playerStat.successfulPasses || 0
      s.passesUnderPressure += playerStat.playerPassesUnderPressure || 0
      s.successfulPassesUnderPressure += playerStat.playerSuccessfulPassesUnderPressure || 0
      s.passesUnderHighPressure += playerStat.playerPassesUnderHighPressure || 0
      s.successfulPassesUnderHighPressure += playerStat.playerSuccessfulPassesUnderHighPressure || 0
      s.distance += playerStat.distance || 0
    }
  }

  return Object.values(playerMap).map((s) => ({
    ...s,
    corsiPct: s.corsiFor + s.corsiAgainst > 0
      ? ((s.corsiFor / (s.corsiFor + s.corsiAgainst)) * 100).toFixed(1)
      : null,
    faceoffPct: s.faceoffsTotal > 0
      ? ((s.faceoffsWon / s.faceoffsTotal) * 100).toFixed(1)
      : null,
    passPct: s.totalPasses > 0
      ? ((s.successfulPasses / s.totalPasses) * 100).toFixed(1)
      : null,
    pressurePassPct: s.passesUnderPressure > 0
      ? ((s.successfulPassesUnderPressure / s.passesUnderPressure) * 100).toFixed(1)
      : null,
    highPressurePassPct: s.passesUnderHighPressure > 0
      ? ((s.successfulPassesUnderHighPressure / s.passesUnderHighPressure) * 100).toFixed(1)
      : null,
    distanceKm: s.distance > 0 ? (s.distance / 1000).toFixed(2) : null,
    toiFormatted: formatTOI(s.timeofice),
  }))
}

// Aggregate goalie stats across all periods
export function aggregateGoalieStats(periods) {
  const goalieMap = {}

  for (const period of periods) {
    for (const g of period.goaliePeriodStats || []) {
      const id = g.playerId
      if (!goalieMap[id]) {
        goalieMap[id] = {
          playerId: g.playerId,
          jerseyId: g.jerseyId,
          teamId: period.teamId,
          shotsOnGoal: 0,
          saves: 0,
          goalsAllowed: 0,
          timeofice: 0,
          byPeriod: [],
        }
      }
      const p = g.period
      goalieMap[id].shotsOnGoal += p.shotsOnGoal || 0
      goalieMap[id].saves += p.saves || 0
      goalieMap[id].goalsAllowed += p.goalsAllowed || 0
      goalieMap[id].timeofice += p.timeofice || 0
      goalieMap[id].byPeriod.push({
        period: period.period,
        shotsOnGoal: p.shotsOnGoal || 0,
        saves: p.saves || 0,
        goalsAllowed: p.goalsAllowed || 0,
        savePct: p.shotsOnGoal > 0
          ? ((p.saves / p.shotsOnGoal) * 100).toFixed(1)
          : '100.0',
      })
    }
  }

  return Object.values(goalieMap).map((g) => ({
    ...g,
    savePct: g.shotsOnGoal > 0
      ? ((g.saves / g.shotsOnGoal) * 100).toFixed(1)
      : '100.0',
    toiFormatted: formatTOI(g.timeofice),
  }))
}

// Sum expectedGoalsPlayer across all players in a period
function periodXG(period) {
  return (period.periodPlayerStats || []).reduce(
    (sum, ps) => sum + (ps.expectedGoalsPlayer || 0),
    0
  )
}

// Get team summary per period for charts
export function getPeriodSummaries(periods) {
  return periods.map((period) => ({
    period: period.period,
    label: period.period <= 3 ? `Erä ${period.period}` : period.period === 4 ? 'Jatkoaika' : `Jatkoaika ${period.period - 3}`,
    goals: period.goals || 0,
    shots: period.shots || 0,
    penaltyMinutes: period.penaltyMinutes || 0,
    faceOffWins: period.faceOffWins || 0,
    powerPlayGoals: period.powerPlayGoals || 0,
    shortHandedGoalsAgainst: period.shortHandedGoalsAgainst || 0,
    totalDistanceTravelled: period.totalDistanceTravelled || 0,
    xG: periodXG(period),
  }))
}

// Aggregate team totals across all periods
export function getTeamTotals(periods) {
  return periods.reduce(
    (acc, period) => ({
      teamId: period.teamId,
      goals: acc.goals + (period.goals || 0),
      shots: acc.shots + (period.shots || 0),
      penaltyMinutes: acc.penaltyMinutes + (period.penaltyMinutes || 0),
      faceOffWins: acc.faceOffWins + (period.faceOffWins || 0),
      powerPlayGoals: acc.powerPlayGoals + (period.powerPlayGoals || 0),
      powerPlayInstances: acc.powerPlayInstances + (period.powerPlayInstances?.length || 0),
      shortHandedGoalsAgainst: acc.shortHandedGoalsAgainst + (period.shortHandedGoalsAgainst || 0),
      shortHandedInstances: acc.shortHandedInstances + (period.shortHandedInstances?.length || 0),
      xG: acc.xG + periodXG(period),
    }),
    {
      teamId: periods[0]?.teamId || '',
      goals: 0, shots: 0, penaltyMinutes: 0, faceOffWins: 0,
      powerPlayGoals: 0, powerPlayInstances: 0,
      shortHandedGoalsAgainst: 0, shortHandedInstances: 0,
      xG: 0,
    }
  )
}

export function formatTOI(seconds) {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// Build a { playerId: totalExpectedGoalsPlayer } map from raw period arrays
export function buildPlayerXGMap(homePeriods, awayPeriods) {
  const map = {}
  for (const period of [...homePeriods, ...awayPeriods]) {
    for (const ps of period.periodPlayerStats || []) {
      map[ps.playerId] = (map[ps.playerId] || 0) + (ps.expectedGoalsPlayer || 0)
    }
  }
  return map
}

// Build a { "playerId:period": expectedGoalsPlayer } map for per-period normalization
export function buildPlayerPeriodXGMap(homePeriods, awayPeriods) {
  const map = {}
  for (const period of [...homePeriods, ...awayPeriods]) {
    for (const ps of period.periodPlayerStats || []) {
      map[`${ps.playerId}:${period.period}`] = ps.expectedGoalsPlayer || 0
    }
  }
  return map
}

// Enrich shots with per-shot xG by diffing consecutive API snapshots.
// - alreadyEnriched: shots from previous polls that already have xG
// - prevPlayerXG / currentPlayerXG: output of buildPlayerXGMap before/after
// - prevShots / currentShots: raw shot arrays from the shotmap endpoint
// Returns the full currentShots array with xG fields where computable.
export function enrichShotsWithXG(alreadyEnriched, prevPlayerXG, currentPlayerXG, prevShots, currentShots) {
  // Build a set of known shot keys from previous snapshot
  const prevKeys = new Set(prevShots.map(s => `${s.shooterId}:${s.gameTime}`))

  // Index already-enriched shots by key for carry-over
  const enrichedMap = {}
  for (const s of alreadyEnriched) {
    if (s.xG != null) {
      enrichedMap[`${s.shooterId}:${s.gameTime}`] = s.xG
    }
  }

  // Find shots that still need xG assignment — either brand-new shots or
  // shots from a previous poll that got xG: null (API hadn't updated yet)
  const newByShooter = {}
  const newShotObjects = {} // key → shot object for positional weighting
  for (const shot of currentShots) {
    const key = `${shot.shooterId}:${shot.gameTime}`
    if (enrichedMap[key] == null) {
      if (!newByShooter[shot.shooterId]) newByShooter[shot.shooterId] = []
      newByShooter[shot.shooterId].push(key)
      newShotObjects[key] = shot
    }
  }

  // Compute per-shot xG from player delta using positional weighting
  const shotXGMap = { ...enrichedMap }
  // Carry over existing confidence values
  const confidenceMap = {}
  for (const s of alreadyEnriched) {
    if (s.xGConfidence != null) {
      confidenceMap[`${s.shooterId}:${s.gameTime}`] = s.xGConfidence
    }
  }

  for (const [playerId, keys] of Object.entries(newByShooter)) {
    const prev = prevPlayerXG[playerId] || 0
    const curr = currentPlayerXG[playerId] || 0
    const delta = curr - prev
    if (delta > 0 && keys.length > 0) {
      const confidence = 1 / keys.length
      // Use positional model to distribute delta proportionally
      // Use each shot's own rightTeam (teams switch sides between periods)
      const batchShots = keys.map(k => newShotObjects[k])
      const rightTeam = batchShots[0]?.rightTeam
      const distributed = distributeXGByPosition(batchShots, delta, rightTeam)
      for (const key of keys) {
        shotXGMap[key] = distributed[key] ?? (delta / keys.length)
        confidenceMap[key] = confidence
      }
    }
  }

  // Return enriched shots
  return currentShots.map(s => {
    const key = `${s.shooterId}:${s.gameTime}`
    return {
      ...s,
      xG: shotXGMap[key] ?? null,
      xGConfidence: confidenceMap[key] ?? null,
    }
  })
}

// Get the period number from a shot's gameTime (seconds)
function shotPeriod(gameTime) {
  if (gameTime <= 1200) return 1
  if (gameTime <= 2400) return 2
  if (gameTime <= 3600) return 3
  return 4 // overtime
}

// Distribute each player's API expectedGoalsPlayer (per period) over that player's shots
// in that period, so the per-shot values always sum exactly to the API total.
//
// - Weight per shot: its measured xG (from snapshot diffing) if it has one, otherwise the
//   positional model estimate. Shots without a measured value are marked as modeled
//   (xGConfidence = MODELED_CONFIDENCE).
// - A player's only shot in a period gets the API total with full confidence (1).
// - Measured shots keep their value and modeled shots split what is left (see targetShares).
// - Shots whose player has no API value for the period keep their own value / model estimate.
//
// apiPlayerPeriodXG: { "playerId:period": xG } from buildPlayerPeriodXGMap
// shots: shots with raw (un-normalized) xG — null when no measured value exists
// Returns new shot objects with display xG values. Input is not modified, so the raw
// values can keep being used for diffing on later polls.
export function normalizeShotXGToAPI(shots, apiPlayerPeriodXG) {
  const weightOf = (s) => (s.xG != null && s.xG > 0 ? s.xG : estimatePositionalXG(s, s.rightTeam))
  const isMeasured = (s) => s.xG != null && s.xG > 0 && s.xGConfidence !== MODELED_CONFIDENCE

  // Group shot indices by player:period
  const groups = {}
  shots.forEach((s, i) => {
    if (!s.shooterId) return
    const key = `${s.shooterId}:${shotPeriod(s.gameTime)}`
    if (!groups[key]) groups[key] = []
    groups[key].push(i)
  })

  const result = shots.map(s => ({
    ...s,
    xGConfidence: isMeasured(s) ? s.xGConfidence : MODELED_CONFIDENCE,
  }))

  for (const [key, indices] of Object.entries(groups)) {
    const weights = indices.map(i => weightOf(shots[i]))
    const apiTotal = apiPlayerPeriodXG[key]

    if (apiTotal == null) {
      indices.forEach((i, j) => { result[i].xG = weights[j] })
      continue
    }

    // Only shot of this player in this period: its xG is exactly the API total
    if (indices.length === 1) {
      result[indices[0]].xG = apiTotal
      result[indices[0]].xGConfidence = 1
      continue
    }

    const values = targetShares(indices.map(i => shots[i]), weights, apiTotal, isMeasured)
    indices.forEach((i, j) => { result[i].xG = values[j] })
  }

  return result
}

// Target per-shot values summing to apiTotal: measured shots keep their value and modeled
// shots split what is left by model weight. If the measured values alone exceed the total
// (or there is nothing left to split), everything is scaled proportionally instead.
function targetShares(groupShots, weights, apiTotal, isMeasured) {
  const measured = groupShots.map(isMeasured)
  const measuredSum = weights.reduce((sum, w, j) => sum + (measured[j] ? w : 0), 0)
  const modeledWeight = weights.reduce((sum, w, j) => sum + (measured[j] ? 0 : w), 0)

  if (modeledWeight > 0 && apiTotal > measuredSum) {
    const left = apiTotal - measuredSum
    return weights.map((w, j) => (measured[j] ? w : left * (w / modeledWeight)))
  }
  const totalWeight = measuredSum + modeledWeight
  return weights.map(w => apiTotal * (w / totalWeight))
}

export function teamShortName(teamId) {
  if (!teamId) return '?'
  const parts = teamId.split(':')
  const slug = parts[parts.length - 1] || parts[0]
  return slug.toUpperCase().replace(/-/g, ' ')
}
