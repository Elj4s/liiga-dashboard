import { useState, useCallback, useRef, useEffect } from 'react'
import {
  aggregatePlayerStats,
  aggregateGoalieStats,
  getPeriodSummaries,
  getTeamTotals,
  buildPlayerXGMap,
  enrichShotsWithXG,
} from '../utils/statsHelpers'

const API_BASE = import.meta.env.DEV ? '' : 'https://liiga.fi'
const POLL_INTERVAL = 20000 // 20 seconds

// --- localStorage persistence for per-shot xG ---
function storageKey(year, gameId) {
  return `liiga-xg:${year}:${gameId}`
}

function saveXGToStorage(year, gameId, shots) {
  // Only save shots that have xG values
  const xgData = {}
  for (const s of shots) {
    if (s.xG != null) {
      xgData[`${s.shooterId}:${s.gameTime}`] = s.xG
    }
  }
  if (Object.keys(xgData).length === 0) return
  try {
    localStorage.setItem(storageKey(year, gameId), JSON.stringify(xgData))
  } catch {
    // localStorage full or unavailable — ignore
  }
}

function loadXGFromStorage(year, gameId) {
  try {
    const raw = localStorage.getItem(storageKey(year, gameId))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function applySavedXG(shots, savedXG) {
  if (!savedXG) return shots
  return shots.map(s => {
    const key = `${s.shooterId}:${s.gameTime}`
    return savedXG[key] != null ? { ...s, xG: savedXG[key] } : s
  })
}

// Fetch remote xG data pushed by the Deno worker to GitHub Pages
async function loadRemoteXG(year, gameId) {
  if (import.meta.env.DEV) return null
  try {
    const base = import.meta.env.BASE_URL || '/'
    const res = await fetch(`${base}data/xg/${year}/${gameId}.json`)
    if (!res.ok) return null
    const data = await res.json()
    return data.shots || null
  } catch {
    return null
  }
}

function buildNameMap(gameData) {
  const nameMap = {}
  if (gameData) {
    for (const p of [...(gameData.homeTeamPlayers || []), ...(gameData.awayTeamPlayers || [])]) {
      nameMap[p.id] = `${p.firstName} ${p.lastName}`
    }
  }
  return nameMap
}

function enrichWithNames(players, nameMap) {
  return players.map((p) => ({ ...p, name: nameMap[p.playerId] || null }))
}

function processData(raw, shots, nameMap, gameId, year) {
  const homePeriods = raw.homeTeam || []
  const awayPeriods = raw.awayTeam || []
  return {
    raw,
    home: {
      periods: getPeriodSummaries(homePeriods),
      players: enrichWithNames(aggregatePlayerStats(homePeriods), nameMap),
      goalies: enrichWithNames(aggregateGoalieStats(homePeriods), nameMap),
      totals: getTeamTotals(homePeriods),
    },
    away: {
      periods: getPeriodSummaries(awayPeriods),
      players: enrichWithNames(aggregatePlayerStats(awayPeriods), nameMap),
      goalies: enrichWithNames(aggregateGoalieStats(awayPeriods), nameMap),
      totals: getTeamTotals(awayPeriods),
    },
    shots,
    nameMap,
    gameId,
    year,
  }
}

export function useGameData() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [isLive, setIsLive] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)

  // Refs for live polling state
  const pollRef = useRef(null)
  const prevPlayerXGRef = useRef({})
  const prevShotsRef = useRef([])
  const enrichedShotsRef = useRef([])
  const currentGameRef = useRef({ gameId: null, year: null })
  const pollCountRef = useRef(0)

  const fetchGame = useCallback(async (gameId, year = 2026) => {
    if (!gameId) return
    setLoading(true)
    setError(null)
    setData(null)
    setIsLive(false)

    // Reset live tracking refs
    prevPlayerXGRef.current = {}
    prevShotsRef.current = []
    enrichedShotsRef.current = []
    currentGameRef.current = { gameId, year }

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

      const nameMap = buildNameMap(gameData)
      const homePeriods = raw.homeTeam || []
      const awayPeriods = raw.awayTeam || []

      // Initialize xG tracking with first snapshot
      prevPlayerXGRef.current = buildPlayerXGMap(homePeriods, awayPeriods)
      prevShotsRef.current = shots
      pollCountRef.current = 0

      // Try remote xG data (from Deno worker) first, then localStorage fallback
      const remoteXG = await loadRemoteXG(year, gameId)
      const savedXG = remoteXG || loadXGFromStorage(year, gameId)
      const enrichedShots = applySavedXG(
        shots.map(s => ({ ...s, xG: null })),
        savedXG
      )
      enrichedShotsRef.current = enrichedShots

      setData(processData(raw, enrichedShots, nameMap, gameId, year))
      setLastUpdated(new Date())

      // Auto-start live mode if game is in progress
      const gameIsLive = gameData?.started === true && gameData?.ended === false
      setIsLive(gameIsLive)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  // Poll function for live mode
  const pollGame = useCallback(async () => {
    const { gameId, year } = currentGameRef.current
    if (!gameId) return

    try {
      const [statsRes, gameRes, shotRes] = await Promise.all([
        fetch(`${API_BASE}/api/v2/games/stats/${year}/${gameId}`),
        fetch(`${API_BASE}/api/v2/games/${year}/${gameId}`),
        fetch(`${API_BASE}/api/v2/shotmap/${year}/${gameId}`),
      ])
      if (!statsRes.ok) return

      const raw = await statsRes.json()
      const gameData = gameRes.ok ? await gameRes.json() : null
      const shots = shotRes.ok
        ? (await shotRes.json()).sort((a, b) => a.gameTime - b.gameTime)
        : []

      const nameMap = buildNameMap(gameData)
      const homePeriods = raw.homeTeam || []
      const awayPeriods = raw.awayTeam || []

      const currentPlayerXG = buildPlayerXGMap(homePeriods, awayPeriods)

      // Enrich new shots with xG by diffing against previous snapshot
      let enrichedShots = enrichShotsWithXG(
        enrichedShotsRef.current,
        prevPlayerXGRef.current,
        currentPlayerXG,
        prevShotsRef.current,
        shots
      )

      // Every 6 polls (~2 min) also refresh remote xG to pick up worker data
      pollCountRef.current += 1
      if (pollCountRef.current % 6 === 0) {
        const remoteXG = await loadRemoteXG(year, gameId)
        if (remoteXG) enrichedShots = applySavedXG(enrichedShots, remoteXG)
      }

      // Update refs for next poll
      prevPlayerXGRef.current = currentPlayerXG
      prevShotsRef.current = shots
      enrichedShotsRef.current = enrichedShots

      // Persist per-shot xG to localStorage
      saveXGToStorage(year, gameId, enrichedShots)

      setData(processData(raw, enrichedShots, nameMap, gameId, year))
      setLastUpdated(new Date())

      // Auto-stop when game ends
      if (gameData?.ended === true) {
        setIsLive(false)
      }
    } catch {
      // Silently ignore poll errors — will retry next interval
    }
  }, [])

  // Manage polling interval
  useEffect(() => {
    if (isLive) {
      pollRef.current = setInterval(pollGame, POLL_INTERVAL)
    } else {
      clearInterval(pollRef.current)
    }
    return () => clearInterval(pollRef.current)
  }, [isLive, pollGame])

  return { data, loading, error, fetchGame, isLive, lastUpdated }
}
