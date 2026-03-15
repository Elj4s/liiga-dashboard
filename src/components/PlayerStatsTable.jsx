import { useState } from 'react'
import { teamShortName } from '../utils/statsHelpers'

const COLUMNS = [
  { key: 'jerseyId', label: '#', align: 'left' },
  { key: 'name', label: 'Nimi', align: 'left', nosort: true },
  { key: 'goals', label: 'G' },
  { key: 'assists', label: 'A' },
  { key: 'points', label: 'P' },
  { key: 'plusminus', label: '+/-' },
  { key: 'shots', label: 'Lauk' },
  { key: 'blockedShots', label: 'Blk' },
  { key: 'penaltyMinutes', label: 'JA' },
  { key: 'toiFormatted', label: 'TOI', sortKey: 'timeofice' },
  { key: 'distanceKm', label: 'km', format: (v) => v != null ? `${v}` : '–' },
  { key: 'expectedGoalsPlayer', label: 'xG', format: (v) => v.toFixed(2) },
  { key: 'expectedGoalsTeam', label: 'xGF', format: (v) => v.toFixed(2), title: 'Oman joukkueen xG pelaajan jääajalla' },
  { key: 'expectedGoalsAgainst', label: 'xGA', format: (v) => v.toFixed(2), title: 'Vastustajan xG pelaajan jääajalla' },
  { key: 'xgPct', label: 'xG%', format: (v) => v != null ? `${v}%` : '–', title: 'xGF / (xGF + xGA) %', computed: true },
  { key: 'corsiPct', label: 'Corsi%', format: (v) => v != null ? `${v}%` : '–' },
  { key: 'faceoffPct', label: 'FO%', format: (v) => v != null ? `${v}%` : '–' },
  { key: 'passPct', label: 'Syöttö%', format: (v) => v != null ? `${v}%` : '–' },
  { key: 'pressurePassPct', label: 'Paine%', format: (v) => v != null ? `${v}%` : '–', title: 'Syöttöprosentti paineen alla' },
  { key: 'highPressurePassPct', label: 'KPaine%', format: (v) => v != null ? `${v}%` : '–', title: 'Syöttöprosentti kovan paineen alla' },
]

export default function PlayerStatsTable({ home, away }) {
  const [sortKey, setSortKey] = useState('points')
  const [sortDir, setSortDir] = useState('desc')
  const [teamFilter, setTeamFilter] = useState('all')

  const homeName = teamShortName(home.totals.teamId)
  const awayName = teamShortName(away.totals.teamId)

  const computeXgPct = (p) => {
    const total = p.expectedGoalsTeam + p.expectedGoalsAgainst
    return total > 0 ? (p.expectedGoalsTeam / total * 100).toFixed(1) : null
  }

  const allPlayers = [
    ...home.players.map((p) => ({ ...p, teamLabel: homeName, teamSide: 'home', xgPct: computeXgPct(p) })),
    ...away.players.map((p) => ({ ...p, teamLabel: awayName, teamSide: 'away', xgPct: computeXgPct(p) })),
  ]

  const filtered = allPlayers.filter((p) => {
    if (teamFilter === 'home') return p.teamSide === 'home'
    if (teamFilter === 'away') return p.teamSide === 'away'
    return true
  })

  const sorted = [...filtered].sort((a, b) => {
    const col = COLUMNS.find((c) => c.key === sortKey)
    const realKey = col?.sortKey || sortKey
    const av = a[realKey]
    const bv = b[realKey]
    if (av == null && bv == null) return 0
    if (av == null) return 1
    if (bv == null) return -1
    if (typeof av === 'string' && typeof bv === 'string') {
      const af = parseFloat(av)
      const bf = parseFloat(bv)
      if (!isNaN(af) && !isNaN(bf)) return sortDir === 'desc' ? bf - af : af - bf
      return sortDir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv)
    }
    return sortDir === 'desc' ? bv - av : av - bv
  })

  function handleSort(key, col) {
    if (col?.nosort) return
    if (key === sortKey) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  function sortIcon(key, col) {
    if (col?.nosort) return null
    if (key !== sortKey) return <span className="text-gray-300 ml-1">↕</span>
    return <span className="text-teal-500 ml-1">{sortDir === 'desc' ? '↓' : '↑'}</span>
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <h2 className="text-lg font-bold text-gray-900">Pelaajatilastot</h2>
        <div className="flex gap-2">
          {['all', 'home', 'away'].map((f) => (
            <button
              key={f}
              onClick={() => setTeamFilter(f)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                teamFilter === f
                  ? 'bg-teal-600 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {f === 'all' ? 'Kaikki' : f === 'home' ? homeName : awayName}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-gray-500 border-b border-gray-200">
              <th className="text-left py-2 pr-3 font-medium">Joukkue</th>
              {COLUMNS.map((col) => (
                <th
                  key={col.key}
                  onClick={() => handleSort(col.key, col)}
                  title={col.title || col.label}
                  className={`py-2 px-2 font-medium select-none whitespace-nowrap ${
                    col.align === 'left' ? 'text-left' : 'text-center'
                  } ${col.nosort ? '' : 'cursor-pointer hover:text-gray-700'}`}
                >
                  {col.label}{sortIcon(col.key, col)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((player) => (
              <tr
                key={`${player.teamSide}-${player.playerId}`}
                className="border-b border-gray-100 hover:bg-gray-50 text-gray-700"
              >
                <td className="py-2 pr-3">
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded ${
                    player.teamSide === 'home'
                      ? 'bg-teal-100 text-teal-700'
                      : 'bg-rose-100 text-rose-600'
                  }`}>
                    {player.teamLabel}
                  </span>
                </td>
                {COLUMNS.map((col) => {
                  const val = player[col.key]
                  const display = col.key === 'name'
                    ? (val ? val.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') : `#${player.jerseyId}`)
                    : col.format ? col.format(val) : (val ?? '–')
                  const isPlus = col.key === 'plusminus' && val > 0
                  const isMinus = col.key === 'plusminus' && val < 0
                  return (
                    <td
                      key={col.key}
                      className={`py-2 px-2 ${col.align === 'left' ? 'text-left' : 'text-center'} ${
                        isPlus ? 'text-emerald-600 font-semibold' :
                        isMinus ? 'text-red-500 font-semibold' : ''
                      }`}
                    >
                      {display}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
