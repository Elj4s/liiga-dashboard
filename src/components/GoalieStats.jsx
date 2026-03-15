import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts'
import { teamShortName } from '../utils/statsHelpers'

export default function GoalieStats({ home, away }) {
  const homeName = teamShortName(home.totals.teamId)
  const awayName = teamShortName(away.totals.teamId)

  const allGoalies = [
    ...home.goalies.map((g) => ({ ...g, teamLabel: homeName, side: 'home' })),
    ...away.goalies.map((g) => ({ ...g, teamLabel: awayName, side: 'away' })),
  ]

  // Build per-period save% chart data
  const allPeriods = [1, 2, 3, 4, 5]
  const chartData = allPeriods
    .map((periodNum) => {
      const label = periodNum <= 3 ? `Erä ${periodNum}` : periodNum === 4 ? 'Jatkoaika' : `JA${periodNum - 3}`
      const row = { name: label }
      for (const g of allGoalies) {
        const p = g.byPeriod.find((b) => b.period === periodNum)
        if (p && p.shotsOnGoal > 0) {
          const lastName = g.name ? g.name.split(' ').slice(-1)[0] : null
          const label = lastName
            ? `${g.teamLabel} ${lastName.charAt(0).toUpperCase() + lastName.slice(1).toLowerCase()}`
            : `${g.teamLabel} #${g.jerseyId}`
          row[label] = parseFloat(p.savePct)
        }
      }
      return row
    })
    .filter((row) => Object.keys(row).length > 1)

  const lineColors = ['#0d9488', '#f43f5e', '#10b981', '#8b5cf6']
  const tooltipStyle = { background: 'white', border: '1px solid #e5e7eb', color: '#111827', borderRadius: '8px' }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <h2 className="text-lg font-bold text-gray-900 mb-4">Maalivahdit</h2>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        {allGoalies.map((g, i) => (
          <div
            key={g.playerId}
            className={`rounded-lg p-4 border ${
              g.side === 'home'
                ? 'bg-teal-50 border-teal-200'
                : 'bg-rose-50 border-rose-200'
            }`}
          >
            <div className={`text-xs font-semibold mb-1 ${g.side === 'home' ? 'text-teal-600' : 'text-rose-500'}`}>{g.teamLabel}</div>
            <div className="text-lg font-bold text-gray-900 mb-3">
              {g.name
                ? g.name.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')
                : `#${g.jerseyId}`}
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <Stat label="Torjunnat" value={g.saves} />
              <Stat label="Päästetyt" value={g.goalsAllowed} />
              <Stat label="Laukaukset" value={g.shotsOnGoal} />
              <Stat label="Torj.%" value={`${g.savePct}%`} highlight />
              <Stat label="Jääaika" value={g.toiFormatted} span />
            </div>
          </div>
        ))}
      </div>

      {/* Save% per period line chart */}
      {chartData.length > 0 && (
        <div>
          <h3 className="text-sm text-gray-500 font-medium mb-3">Torjuntaprosentti per erä</h3>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={chartData} margin={{ top: 5, right: 20, left: -10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
              <XAxis dataKey="name" tick={{ fill: '#6b7280', fontSize: 12 }} />
              <YAxis domain={[60, 100]} tick={{ fill: '#6b7280', fontSize: 12 }} unit="%" />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v) => `${v}%`}
              />
              <Legend wrapperStyle={{ color: '#6b7280', fontSize: 12 }} />
              {allGoalies.map((g, i) => {
                const lastName = g.name ? g.name.split(' ').slice(-1)[0] : null
                const key = lastName
                  ? `${g.teamLabel} ${lastName.charAt(0).toUpperCase() + lastName.slice(1).toLowerCase()}`
                  : `${g.teamLabel} #${g.jerseyId}`
                return (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke={lineColors[i % lineColors.length]}
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    connectNulls={false}
                  />
                )
              })}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, highlight, span }) {
  return (
    <div className={span ? 'col-span-2' : ''}>
      <div className="text-xs text-gray-500">{label}</div>
      <div className={`font-semibold ${highlight ? 'text-emerald-600 text-base' : 'text-gray-800'}`}>
        {value}
      </div>
    </div>
  )
}
