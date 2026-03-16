import { teamShortName } from '../utils/statsHelpers'

export default function PowerPlayStats({ home, away }) {
  const homeName = teamShortName(home.totals.teamId)
  const awayName = teamShortName(away.totals.teamId)

  const teams = [
    { label: homeName, totals: home.totals, side: 'home' },
    { label: awayName, totals: away.totals, side: 'away' },
  ]

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <h2 className="text-lg font-bold text-gray-900 mb-4">Erikoistilanteet</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        {teams.map((team) => {
          const ppOpps = team.totals.powerPlayInstances
          const ppGoals = team.totals.powerPlayGoals
          const ppPct = ppOpps > 0 ? ((ppGoals / ppOpps) * 100).toFixed(1) : '0.0'

          const pkOpps = team.totals.shortHandedInstances
          const pkAllowed = team.totals.shortHandedGoalsAgainst
          const pkPct = pkOpps > 0
            ? (((pkOpps - pkAllowed) / pkOpps) * 100).toFixed(1)
            : '100.0'

          return (
            <div
              key={team.label}
              className={`rounded-lg p-4 border ${
                team.side === 'home'
                  ? 'bg-teal-50 border-teal-200'
                  : 'bg-rose-50 border-rose-200'
              }`}
            >
              <div className={`text-base font-bold mb-4 ${team.side === 'home' ? 'text-teal-700' : 'text-rose-600'}`}>{team.label}</div>

              {/* Power Play */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-amber-600 uppercase tracking-wide">Ylivoima</span>
                  <span className="text-lg font-black text-gray-900">{ppPct}%</span>
                </div>
                <div className="text-xs text-gray-500 mb-2">
                  {ppGoals} maalia / {ppOpps} tilanne{ppOpps !== 1 ? 'tta' : ''}
                </div>
                <div className="h-3 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 rounded-full transition-all"
                    style={{ width: `${Math.min(parseFloat(ppPct), 100)}%` }}
                  />
                </div>
              </div>

              {/* Penalty Kill */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-red-500 uppercase tracking-wide">Alivoima</span>
                  <span className="text-lg font-black text-gray-900">{pkPct}%</span>
                </div>
                <div className="text-xs text-gray-500 mb-2">
                  {pkAllowed} päästettyä / {pkOpps} tilanne{pkOpps !== 1 ? 'tta' : ''}
                </div>
                <div className="h-3 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-red-500 rounded-full transition-all"
                    style={{ width: `${Math.min(parseFloat(pkPct), 100)}%` }}
                  />
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Summary table */}
      <div className="mt-6 overflow-x-auto">
        <table className="w-full text-sm text-gray-700">
          <thead>
            <tr className="text-xs text-gray-500 border-b border-gray-200">
              <th className="text-left py-2 pr-4">Joukkue</th>
              <th className="text-center py-2 px-3">YV-tilanteet</th>
              <th className="text-center py-2 px-3">YV-maalit</th>
              <th className="text-center py-2 px-3">YV%</th>
              <th className="text-center py-2 px-3">AV-tilanteet</th>
              <th className="text-center py-2 px-3">Päästetyt</th>
              <th className="text-center py-2 px-3">PK%</th>
              <th className="text-center py-2 px-3">Jäähyminuutit</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => {
              const ppOpps = team.totals.powerPlayInstances
              const ppGoals = team.totals.powerPlayGoals
              const ppPct = ppOpps > 0 ? ((ppGoals / ppOpps) * 100).toFixed(1) : '0.0'
              const pkOpps = team.totals.shortHandedInstances
              const pkAllowed = team.totals.shortHandedGoalsAgainst
              const pkPct = pkOpps > 0 ? (((pkOpps - pkAllowed) / pkOpps) * 100).toFixed(1) : '100.0'
              return (
                <tr key={team.label} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="py-2 pr-4 font-semibold">{team.label}</td>
                  <td className="text-center py-2 px-3">{ppOpps}</td>
                  <td className="text-center py-2 px-3">{ppGoals}</td>
                  <td className="text-center py-2 px-3 text-amber-600 font-semibold">{ppPct}%</td>
                  <td className="text-center py-2 px-3">{pkOpps}</td>
                  <td className="text-center py-2 px-3">{pkAllowed}</td>
                  <td className="text-center py-2 px-3 text-red-500 font-semibold">{pkPct}%</td>
                  <td className="text-center py-2 px-3">{team.totals.penaltyMinutes}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
