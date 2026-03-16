import { useState, useCallback } from 'react'
import {
  aggregatePlayerStats,
  aggregateGoalieStats,
  getPeriodSummaries,
  getTeamTotals,
} from '../utils/statsHelpers'

const API_BASE = import.meta.env.DEV ? '' : 'https://liiga.fi'

export function useGameData() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const fetchGame = useCallback(async (gameId, year = 2026) => {
    if (!gameId) return
    setLoading(true)
    setError(null)
    setData(null)

    try {
      const [statsRes, gameRes, shotRes] = await Promise.all([
        fetch(`${API_BASE}/api/v2/games/stats/${year}/${gameId}`),
        fetch(`${API_BASE}/api/v2/games/${year}/${gameId}`),
        fetch(`${API_BASE}/api/v2/shotmap/${year}/${gameId}`),
      ])
      if (!statsRes.ok) {
        throw new Error(`Ottelua ${gameId} ei löydy (HTTP ${statsRes.status})`)
      }
      const raw = await statsRes.json()
      const gameData = gameRes.ok ? await gameRes.json() : null
      const shots = shotRes.ok
        ? (await shotRes.json()).sort((a, b) => a.gameTime - b.gameTime)
        : []

      // Build playerId -> name map from game endpoint
      const nameMap = {}
      if (gameData) {
        for (const p of [...(gameData.homeTeamPlayers || []), ...(gameData.awayTeamPlayers || [])]) {
          nameMap[p.id] = `${p.firstName} ${p.lastName}`
        }
      }

      function enrichWithNames(players) {
        return players.map((p) => ({ ...p, name: nameMap[p.playerId] || null }))
      }

      const homePeriods = raw.homeTeam || []
      const awayPeriods = raw.awayTeam || []

      setData({
        raw,
        home: {
          periods: getPeriodSummaries(homePeriods),
          players: enrichWithNames(aggregatePlayerStats(homePeriods)),
          goalies: enrichWithNames(aggregateGoalieStats(homePeriods)),
          totals: getTeamTotals(homePeriods),
        },
        away: {
          periods: getPeriodSummaries(awayPeriods),
          players: enrichWithNames(aggregatePlayerStats(awayPeriods)),
          goalies: enrichWithNames(aggregateGoalieStats(awayPeriods)),
          totals: getTeamTotals(awayPeriods),
        },
        shots,
        nameMap,
        gameId,
        year,
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  return { data, loading, error, fetchGame }
}
