import { useState, useEffect, useCallback } from 'react'

const API_BASE = import.meta.env.DEV ? '' : 'https://liiga.fi'

// Liiga seasons are named by the year they end in: from September 2026 on, the season is 2027 (2026–27)
const CURRENT_SEASON = new Date().getMonth() >= 8 ? new Date().getFullYear() + 1 : new Date().getFullYear()

const SEASONS = Array.from({ length: 4 }, (_, i) => {
  const end = CURRENT_SEASON - i
  return { value: end, label: `${end - 1}–${String(end).slice(-2)}` }
})

const TOURNAMENTS = [
  { value: 'runkosarja', label: 'Runkosarja' },
  { value: 'playoffs', label: 'Pudotuspelit' },
  { value: 'finaali', label: 'Finaali' },
]

const WEEKS = Array.from({ length: 35 }, (_, i) => i + 1)

// Palauttaa nykyisen kausiviikon laskemalla päivät kauden alkupäivästä
const SEASON_STARTS = {
  2027: new Date(2026, 8, 1), // 1.9.2026
  2026: new Date(2025, 8, 18), // 18.9.2025
  2025: new Date(2024, 8, 12), // 12.9.2024
  2024: new Date(2023, 8, 14), // 14.9.2023
}

// Pudotuspelit maalis–toukokuussa, muuten runkosarja
const DEFAULT_TOURNAMENT = [2, 3, 4].includes(new Date().getMonth()) ? 'playoffs' : 'runkosarja'

function getCurrentSeasonWeek(season = CURRENT_SEASON) {
  // Tuntemattomalle kaudelle arvioidaan alkupäiväksi 15.9.
  const start = SEASON_STARTS[season] ?? new Date(season - 1, 8, 15)
  const daysDiff = Math.floor((new Date() - start) / (1000 * 60 * 60 * 24))
  return Math.max(1, Math.min(35, Math.floor(daysDiff / 7) + 1))
}

const SELECT_CLASS =
  'bg-white border border-gray-300 text-gray-900 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500 disabled:bg-gray-50 disabled:text-gray-400'

function formatGame(game) {
  const date = new Date(game.start).toLocaleDateString('fi-FI', {
    day: 'numeric',
    month: 'numeric',
  })
  const home = game.homeTeam?.teamName ?? '?'
  const away = game.awayTeam?.teamName ?? '?'
  return `${home} – ${away}  (${date})`
}

export default function GameInput({ onFetch, loading }) {
  const [season, setSeason] = useState(CURRENT_SEASON)
  const [tournament, setTournament] = useState(DEFAULT_TOURNAMENT)
  const [week, setWeek] = useState(DEFAULT_TOURNAMENT === 'runkosarja' ? getCurrentSeasonWeek(CURRENT_SEASON) : 1)

  const [games, setGames] = useState([])
  const [gamesLoading, setGamesLoading] = useState(false)
  const [gamesError, setGamesError] = useState(null)
  const [selectedGameId, setSelectedGameId] = useState('')

  const fetchWeekGames = useCallback(async (t, w, s) => {
    setGamesLoading(true)
    setGamesError(null)
    setGames([])
    setSelectedGameId('')
    try {
      const res = await fetch(`${API_BASE}/api/v2/games?tournament=${t}&week=${w}&season=${s}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      setGames(Array.isArray(data) ? data : [])
    } catch {
      setGamesError('Otteluita ei löydy tälle viikolle')
    } finally {
      setGamesLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchWeekGames(tournament, week, season)
  }, [tournament, week, season, fetchWeekGames])

  function handleGameSelect(e) {
    const id = e.target.value
    setSelectedGameId(id)
    if (id) onFetch(id, season)
  }

  const gameSelectPlaceholder = gamesLoading
    ? 'Haetaan otteluita…'
    : gamesError
    ? gamesError
    : games.length === 0
    ? 'Ei otteluita'
    : 'Valitse ottelu'

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">🏒 Liiga-otteluanalyysi</h1>
      <p className="text-gray-500 text-sm mb-4">
        Valitse kausi, turnaus ja viikko nähdäksesi ottelut
      </p>

      <div className="flex gap-3 flex-wrap items-end">
        {/* Kausi */}
        <div className="flex flex-col gap-1">
          <label className="text-xs text-gray-500 font-medium">Kausi</label>
          <select
            value={season}
            onChange={(e) => setSeason(Number(e.target.value))}
            className={SELECT_CLASS}
          >
            {SEASONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        {/* Turnaus */}
        <div className="flex flex-col gap-1">
          <label className="text-xs text-gray-500 font-medium">Turnaus</label>
          <select
            value={tournament}
            onChange={(e) => {
              const t = e.target.value
              setTournament(t)
              setWeek(t === 'runkosarja' ? getCurrentSeasonWeek(season) : 1)
            }}
            className={SELECT_CLASS}
          >
            {TOURNAMENTS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {/* Viikko */}
        <div className="flex flex-col gap-1">
          <label className="text-xs text-gray-500 font-medium">Viikko</label>
          <select
            value={week}
            onChange={(e) => setWeek(Number(e.target.value))}
            className={SELECT_CLASS}
          >
            {WEEKS.map((w) => (
              <option key={w} value={w}>
                Viikko {w}
              </option>
            ))}
          </select>
        </div>

        {/* Ottelu */}
        <div className="flex flex-col gap-1 flex-1 min-w-[220px]">
          <label className="text-xs text-gray-500 font-medium">
            Ottelu
            {gamesLoading && (
              <span className="ml-2 text-teal-500 animate-pulse">● Haetaan…</span>
            )}
          </label>
          <select
            value={selectedGameId}
            onChange={handleGameSelect}
            disabled={gamesLoading || loading || games.length === 0}
            className={SELECT_CLASS}
          >
            <option value="">{gameSelectPlaceholder}</option>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {formatGame(g)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {gamesError && (
        <p className="text-red-500 text-xs mt-2">{gamesError}</p>
      )}
    </div>
  )
}
