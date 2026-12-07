import { useState, useCallback, useRef, useEffect } from 'react'
import {
  aggregatePlayerStats,
  aggregateGoalieStats,
  getPeriodSummaries,
  getTeamTotals,
  buildPlayerXGMap,
  buildPlayerPeriodXGMap,
  enrichShotsWithXG,
  normalizeShotXGToAPI,
} from '../utils/statsHelpers'
import { estimateGameXG } from '../utils/xgModel'

const API_BASE = import.meta.env.DEV ? '' : 'https://liiga.fi'
const POLL_INTERVAL = 20000 // 20 seconds
const UPCOMING_CHECK_INTERVAL = 60000 // 60 seconds

// --- localStorage persistence for per-shot xG ---
// Bump version when the xG model changes to invalidate old caches
const XG_CACHE_VERSION = 3
function storageKey(year, gameId) {
  return `liiga-xg:v${XG_CACHE_VERSION}:${year}:${gameId}`
}

function saveXGToStorage(year, gameId, shots) {
  // Save shots that have xG values, including confidence
  const xgData = {}
  for (const s of shots) {
    if (s.xG != null) {
      xgData[`${s.shooterId}:${s.gameTime}`] = {
        xG: s.xG,
        confidence: s.xGConfidence ?? null,
      }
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
    const saved = savedXG[key]
    if (saved == null) return s
    // Support both new format { xG, confidence } and legacy format (plain number)
    if (typeof saved === 'object') {
      return { ...s, xG: saved.xG, xGConfidence: saved.confidence ?? null }
    }
    return { ...s, xG: saved }
  })
}

// Fetch xG computed by the Cloudflare worker (xg-worker/) since the start of the game.
// The worker URL comes from VITE_XG_API_URL at build time; without it, remote xG is skipped.
// Returns map in { key: { xG, confidence } } format (or legacy { key: number })
const XG_API_URL = import.meta.env.VITE_XG_API_URL

async function loadRemoteXG(year, gameId) {
  if (!XG_API_URL) return null
  try {
    const res = await fetch(`${XG_API_URL}/xg/${year}/${gameId}`)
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
  const [gameStatus, setGameStatus] = useState(null) // 'upcoming' | 'live' | 'ended'

  // Refs for live polling state
  const pollRef = useRef(null)
  const upcomingCheckRef = useRef(null)
  const prevPlayerXGRef = useRef({})
  const prevShotsRef = useRef([])
  const enrichedShotsRef = useRef([])
  const currentGameRef = useRef({ gameId: null, year: null })
  const pollCountRef = useRef(0)
  const gameStatusRef = useRef(null)

  const fetchGame = useCallback(async (gameId, year) => {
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
      let enrichedShots = applySavedXG(
        shots.map(s => ({ ...s, xG: null })),
        savedXG
      )

      // Auto-start live mode if game is in progress
      const gameIsLive = gameData?.game?.started === true && gameData?.game?.ended === false
      setIsLive(gameIsLive)

      // Determine game status (started/ended are nested under `game` in the API response);
      // fall back to stats data in case the flags lag behind for finished games
      const totalShots = [...homePeriods, ...awayPeriods].reduce((n, p) => n + (p.shots || 0), 0)
      const hasStats = totalShots > 0
      let status
      if (gameData?.game?.ended === true || (hasStats && !gameIsLive)) {
        status = 'ended'
      } else if (gameIsLive) {
        status = 'live'
      } else {
        status = 'upcoming'
      }
      setGameStatus(status)

      // For completed games without saved xG, use the positional model
      // to estimate per-shot xG (raw model values, no scaling to API totals)
      const hasAnyXG = enrichedShots.some(s => s.xG != null)
      if (status === 'ended' && !hasAnyXG && shots.length > 0) {
        enrichedShots = estimateGameXG(shots)
        saveXGToStorage(year, gameId, enrichedShots)
      }

      // Normalize per-shot xG per period so totals match API expectedGoalsPlayer
      const playerPeriodXG = buildPlayerPeriodXGMap(homePeriods, awayPeriods)
      enrichedShots = normalizeShotXGToAPI(enrichedShots, playerPeriodXG)

      enrichedShotsRef.current = enrichedShots

      setData(processData(raw, enrichedShots, nameMap, gameId, year))
      setLastUpdated(new Date())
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

      // Normalize per-shot xG per period so totals match API expectedGoalsPlayer
      const playerPeriodXG = buildPlayerPeriodXGMap(homePeriods, awayPeriods)
      enrichedShots = normalizeShotXGToAPI(enrichedShots, playerPeriodXG)

      // Update refs for next poll
      prevPlayerXGRef.current = currentPlayerXG
      prevShotsRef.current = shots
      enrichedShotsRef.current = enrichedShots

      // Persist per-shot xG to localStorage
      saveXGToStorage(year, gameId, enrichedShots)

      setData(processData(raw, enrichedShots, nameMap, gameId, year))
      setLastUpdated(new Date())

      // Auto-stop when game ends
      if (gameData?.game?.ended === true) {
        setIsLive(false)
      }
    } catch {
      // Silently ignore poll errors — will retry next interval
    }
  }, [])

  // Manage live polling interval
  useEffect(() => {
    if (isLive) {
      pollRef.current = setInterval(pollGame, POLL_INTERVAL)
    } else {
      clearInterval(pollRef.current)
    }
    return () => clearInterval(pollRef.current)
  }, [isLive, pollGame])

  // Keep ref in sync so the interval callback always sees the latest status
  useEffect(() => {
    gameStatusRef.current = gameStatus
  }, [gameStatus])

  // Poll game status every 60s for upcoming games so live mode auto-starts
  useEffect(() => {
    if (gameStatus !== 'upcoming') {
      clearInterval(upcomingCheckRef.current)
      return
    }
    upcomingCheckRef.current = setInterval(async () => {
      const { gameId, year } = currentGameRef.current
      if (!gameId || gameStatusRef.current !== 'upcoming') return
      try {
        const res = await fetch(`${API_BASE}/api/v2/games/${year}/${gameId}`)
        if (!res.ok) return
        const g = await res.json()
        if (g?.game?.started === true) {
          // Game has started — do a full re-fetch to kick off live polling
          fetchGame(gameId, year)
        }
      } catch {
        // ignore
      }
    }, UPCOMING_CHECK_INTERVAL)
    return () => clearInterval(upcomingCheckRef.current)
  }, [gameStatus, fetchGame])

  return { data, loading, error, fetchGame, isLive, lastUpdated, gameStatus }
}
