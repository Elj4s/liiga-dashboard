import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts'
import { teamShortName } from '../utils/statsHelpers'

export default function PeriodBreakdown({ home, away }) {
  const homeName = teamShortName(home.totals.teamId)
  const awayName = teamShortName(away.totals.teamId)

  // Merge period data
  const allPeriods = [...new Set([
    ...home.periods.map((p) => p.period),
    ...away.periods.map((p) => p.period),
  ])].sort((a, b) => a - b)

  const shotsData = allPeriods.map((periodNum) => {
    const hp = home.periods.find((p) => p.period === periodNum)
    const ap = away.periods.find((p) => p.period === periodNum)
    const label = periodNum <= 3 ? `Erä ${periodNum}` : periodNum === 4 ? 'Jatkoaika' : `JA${periodNum - 3}`
    return {
      name: label,
      [homeName]: hp?.shots ?? 0,
      [awayName]: ap?.shots ?? 0,
    }
  })

  const xgData = allPeriods.map((periodNum) => {
    const hp = home.periods.find((p) => p.period === periodNum)
    const ap = away.periods.find((p) => p.period === periodNum)
    const label = periodNum <= 3 ? `Erä ${periodNum}` : periodNum === 4 ? 'Jatkoaika' : `JA${periodNum - 3}`
    return {
      name: label,
      [homeName]: +(hp?.xG ?? 0).toFixed(2),
      [awayName]: +(ap?.xG ?? 0).toFixed(2),
    }
  })

  const faceoffData = allPeriods.map((periodNum) => {
    const hp = home.periods.find((p) => p.period === periodNum)
    const ap = away.periods.find((p) => p.period === periodNum)
    const label = periodNum <= 3 ? `Erä ${periodNum}` : periodNum === 4 ? 'Jatkoaika' : `JA${periodNum - 3}`
    const hWins = hp?.faceOffWins ?? 0
    const aWins = ap?.faceOffWins ?? 0
    const total = hWins + aWins
    return {
      name: label,
      [homeName]: total > 0 ? +((hWins / total) * 100).toFixed(1) : 50,
      [awayName]: total > 0 ? +((aWins / total) * 100).toFixed(1) : 50,
    }
  })

  const tooltipStyle = { background: 'white', border: '1px solid #e5e7eb', color: '#111827', borderRadius: '8px' }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <h2 className="text-lg font-bold text-gray-900 mb-4">Eräkohtainen analyysi</h2>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div>
          <h3 className="text-sm text-gray-500 font-medium mb-3">xG per erä</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={xgData} margin={{ top: 0, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
              <XAxis dataKey="name" tick={{ fill: '#6b7280', fontSize: 12 }} />
              <YAxis tick={{ fill: '#6b7280', fontSize: 12 }} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ color: '#6b7280', fontSize: 12 }} />
              <Bar dataKey={homeName} fill="#0d9488" radius={[3, 3, 0, 0]} />
              <Bar dataKey={awayName} fill="#f43f5e" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div>
          <h3 className="text-sm text-gray-500 font-medium mb-3">Laukaukset per erä</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={shotsData} margin={{ top: 0, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
              <XAxis dataKey="name" tick={{ fill: '#6b7280', fontSize: 12 }} />
              <YAxis tick={{ fill: '#6b7280', fontSize: 12 }} />
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ color: '#6b7280', fontSize: 12 }} />
              <Bar dataKey={homeName} fill="#0d9488" radius={[3, 3, 0, 0]} />
              <Bar dataKey={awayName} fill="#f43f5e" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div>
          <h3 className="text-sm text-gray-500 font-medium mb-3">Faceoff-voittoprosentti per erä</h3>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={faceoffData} margin={{ top: 0, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
              <XAxis dataKey="name" tick={{ fill: '#6b7280', fontSize: 12 }} />
              <YAxis domain={[0, 100]} tick={{ fill: '#6b7280', fontSize: 12 }} unit="%" />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(v) => `${v}%`}
              />
              <Legend wrapperStyle={{ color: '#6b7280', fontSize: 12 }} />
              <Bar dataKey={homeName} fill="#0d9488" radius={[3, 3, 0, 0]} />
              <Bar dataKey={awayName} fill="#f43f5e" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Period summary table */}
        <div className="lg:col-span-3 overflow-x-auto">
          <h3 className="text-sm text-gray-500 font-medium mb-3">Eräyhteenveto</h3>
          <table className="w-full text-sm text-gray-700">
            <thead>
              <tr className="text-xs text-gray-500 border-b border-gray-200">
                <th className="text-left py-2 pr-4">Erä</th>
                <th className="text-center py-2 px-2">Koti xG</th>
                <th className="text-center py-2 px-2">Vieras xG</th>
                <th className="text-center py-2 px-2">Koti G</th>
                <th className="text-center py-2 px-2">Vieras G</th>
                <th className="text-center py-2 px-2">Koti Lauk</th>
                <th className="text-center py-2 px-2">Vieras Lauk</th>
                <th className="text-center py-2 px-2">Koti JA-min</th>
                <th className="text-center py-2 px-2">Vieras JA-min</th>
              </tr>
            </thead>
            <tbody>
              {allPeriods.map((periodNum) => {
                const hp = home.periods.find((p) => p.period === periodNum)
                const ap = away.periods.find((p) => p.period === periodNum)
                const label = periodNum <= 3 ? `Erä ${periodNum}` : periodNum === 4 ? 'Jatkoaika' : `JA${periodNum - 3}`
                return (
                  <tr key={periodNum} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="py-2 pr-4 font-medium">{label}</td>
                    <td className="text-center py-2 px-2 font-semibold">{(hp?.xG ?? 0).toFixed(2)}</td>
                    <td className="text-center py-2 px-2 font-semibold">{(ap?.xG ?? 0).toFixed(2)}</td>
                    <td className="text-center py-2 px-2">{hp?.goals ?? 0}</td>
                    <td className="text-center py-2 px-2">{ap?.goals ?? 0}</td>
                    <td className="text-center py-2 px-2">{hp?.shots ?? 0}</td>
                    <td className="text-center py-2 px-2">{ap?.shots ?? 0}</td>
                    <td className="text-center py-2 px-2">{hp?.penaltyMinutes ?? 0}</td>
                    <td className="text-center py-2 px-2">{ap?.penaltyMinutes ?? 0}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
