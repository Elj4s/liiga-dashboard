import { teamShortName } from '../utils/statsHelpers'

export default function GameHeader({ data }) {
  const { home, away, gameId, year } = data
  const homeGoals = home.totals.goals
  const awayGoals = away.totals.goals
  const homeName = teamShortName(home.totals.teamId)
  const awayName = teamShortName(away.totals.teamId)

  // Determine period labels
  const allPeriods = [...new Set([
    ...home.periods.map((p) => p.period),
    ...away.periods.map((p) => p.period),
  ])].sort((a, b) => a - b)

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <div className="text-xs text-gray-400 mb-3 font-medium uppercase tracking-wide">Ottelu #{gameId} · Kausi {year - 1}–{String(year).slice(2)}</div>
      <div className="flex items-center justify-center gap-6 flex-wrap">
        {/* Kotijoukkue */}
        <div className="text-center flex-1 min-w-[120px]">
          <div className="text-xs text-teal-600 font-semibold uppercase tracking-wide mb-1">Koti</div>
          <div className="text-2xl font-bold text-gray-900">{homeName}</div>
        </div>

        {/* Tulos */}
        <div className="text-center">
          <div className="text-5xl font-black text-gray-900 tracking-tight">
            <span className={homeGoals > awayGoals ? 'text-emerald-600' : ''}>{homeGoals}</span>
            <span className="text-gray-300 mx-2">–</span>
            <span className={awayGoals > homeGoals ? 'text-emerald-600' : ''}>{awayGoals}</span>
          </div>
          {/* Per-period scores */}
          <div className="flex gap-2 mt-2 justify-center flex-wrap">
            {allPeriods.map((periodNum) => {
              const hp = home.periods.find((p) => p.period === periodNum)
              const ap = away.periods.find((p) => p.period === periodNum)
              const label = periodNum <= 3 ? `E${periodNum}` : periodNum === 4 ? 'JA' : `JA${periodNum - 3}`
              return (
                <div key={periodNum} className="bg-gray-100 rounded px-2 py-1 text-xs text-gray-600 text-center">
                  <div className="text-gray-400 text-[10px]">{label}</div>
                  <div>{hp?.goals ?? 0}–{ap?.goals ?? 0}</div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Vierasjoukkue */}
        <div className="text-center flex-1 min-w-[120px]">
          <div className="text-xs text-rose-500 font-semibold uppercase tracking-wide mb-1">Vieras</div>
          <div className="text-2xl font-bold text-gray-900">{awayName}</div>
        </div>
      </div>

      {/* xG bar — Liiga-style */}
      <XGBar home={home.totals.xG} away={away.totals.xG} />

      {/* Quick stats bar */}
      <div className="grid grid-cols-3 gap-4 mt-4 pt-4 border-t border-gray-100">
        <StatRow label="Laukaukset" home={home.totals.shots} away={away.totals.shots} />
        <StatRow label="Jäähyminuutit" home={home.totals.penaltyMinutes} away={away.totals.penaltyMinutes} invert />
        <StatRow label="Faceoff-voitot" home={home.totals.faceOffWins} away={away.totals.faceOffWins} />
      </div>
    </div>
  )
}

function XGBar({ home, away }) {
  const total = home + away
  const homePct = total > 0 ? (home / total) * 100 : 50

  return (
    <div className="mt-5">
      <div className="flex items-center gap-3">
        <span className="text-lg font-bold text-gray-900 w-14 text-right tabular-nums">{home.toFixed(2)}</span>
        <div className="flex-1 relative">
          <div className="flex h-6 rounded-full overflow-hidden bg-gray-200">
            <div
              className="bg-teal-500 transition-all duration-500"
              style={{ width: `${homePct}%` }}
            />
            <div
              className="bg-rose-400 transition-all duration-500"
              style={{ width: `${100 - homePct}%` }}
            />
          </div>
          <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-white drop-shadow">xG</span>
        </div>
        <span className="text-lg font-bold text-gray-900 w-14 tabular-nums">{away.toFixed(2)}</span>
      </div>
    </div>
  )
}

function StatRow({ label, home, away, invert, decimals }) {
  const total = home + away
  const homePct = total > 0 ? (home / total) * 100 : 50
  const isHomeBetter = invert ? home < away : home > away
  const isAwayBetter = invert ? away < home : away > home
  const fmt = (v) => decimals != null ? v.toFixed(decimals) : v

  return (
    <div>
      <div className="text-xs text-gray-500 text-center mb-1 font-medium">{label}</div>
      <div className="flex items-center gap-2">
        <span className={`text-sm font-semibold w-10 text-right ${isHomeBetter ? 'text-emerald-600' : 'text-gray-500'}`}>{fmt(home)}</span>
        <div className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-teal-500 rounded-full"
            style={{ width: `${homePct}%` }}
          />
        </div>
        <span className={`text-sm font-semibold w-10 ${isAwayBetter ? 'text-emerald-600' : 'text-gray-500'}`}>{fmt(away)}</span>
      </div>
    </div>
  )
}
