import {
  ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip,
  BarChart, Bar, Legend, ResponsiveContainer, Cell, ReferenceLine
} from 'recharts'
import { teamShortName } from '../utils/statsHelpers'

export default function AdvancedMetrics({ home, away }) {
  const homeName = teamShortName(home.totals.teamId)
  const awayName = teamShortName(away.totals.teamId)

  // Scatter: xG vs shots for all skaters with > 0 shots or xG
  const scatterData = [
    ...home.players
      .filter((p) => p.shots > 0 || p.expectedGoalsPlayer > 0)
      .map((p) => ({ x: p.shots, y: +p.expectedGoalsPlayer.toFixed(3), name: `#${p.jerseyId}`, team: 'home' })),
    ...away.players
      .filter((p) => p.shots > 0 || p.expectedGoalsPlayer > 0)
      .map((p) => ({ x: p.shots, y: +p.expectedGoalsPlayer.toFixed(3), name: `#${p.jerseyId}`, team: 'away' })),
  ]

  // Corsi% bar – top 10 players by corsi (min 5 shifts)
  const corsiPlayers = [
    ...home.players.map((p) => ({ ...p, team: 'home', label: `#${p.jerseyId}` })),
    ...away.players.map((p) => ({ ...p, team: 'away', label: `#${p.jerseyId}` })),
  ]
    .filter((p) => p.corsiPct != null && (p.corsiFor + p.corsiAgainst) >= 3)
    .sort((a, b) => parseFloat(b.corsiPct) - parseFloat(a.corsiPct))
    .slice(0, 12)
    .map((p) => ({ name: p.label, value: parseFloat(p.corsiPct), team: p.team }))

  // xG impact – top players by xGF-xGA differential
  const xgImpact = [
    ...home.players.map((p) => ({ ...p, team: 'home', label: `#${p.jerseyId}` })),
    ...away.players.map((p) => ({ ...p, team: 'away', label: `#${p.jerseyId}` })),
  ]
    .filter((p) => p.expectedGoalsTeam > 0 || p.expectedGoalsAgainst > 0)
    .map((p) => ({
      name: p.label,
      playerName: p.name ? p.name.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') : p.label,
      xGF: +p.expectedGoalsTeam.toFixed(2),
      xGA: +(-p.expectedGoalsAgainst).toFixed(2),
      diff: +(p.expectedGoalsTeam - p.expectedGoalsAgainst).toFixed(2),
      team: p.team,
    }))
    .sort((a, b) => b.diff - a.diff)
    .slice(0, 14)

  // TOI bar – top 15 by TOI
  const toiPlayers = [
    ...home.players.map((p) => ({ ...p, team: 'home', label: `#${p.jerseyId}` })),
    ...away.players.map((p) => ({ ...p, team: 'away', label: `#${p.jerseyId}` })),
  ]
    .filter((p) => p.timeofice > 0)
    .sort((a, b) => b.timeofice - a.timeofice)
    .slice(0, 14)
    .map((p) => ({
      name: p.label,
      playerName: p.name ? p.name.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') : p.label,
      value: +(p.timeofice / 60).toFixed(1),
      timeRaw: p.timeofice,
      team: p.team,
    }))

  const tooltipStyle = { background: 'white', border: '1px solid #e5e7eb', color: '#111827', borderRadius: '8px' }

  const CustomScatterTooltip = ({ active, payload }) => {
    if (active && payload?.length) {
      const d = payload[0]?.payload
      return (
        <div className="bg-white border border-gray-200 rounded-lg p-2 text-xs text-gray-800 shadow-sm">
          <div className="font-bold">{d?.name} ({d?.team === 'home' ? homeName : awayName})</div>
          <div>Laukaukset: {d?.x}</div>
          <div>xG: {d?.y}</div>
        </div>
      )
    }
    return null
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <h2 className="text-lg font-bold text-gray-900 mb-4">Edistyneet mittarit</h2>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* xG vs Shots scatter */}
        <div>
          <h3 className="text-sm text-gray-500 font-medium mb-3">xG vs Laukaukset (pelaajittain)</h3>
          <ResponsiveContainer width="100%" height={260}>
            <ScatterChart margin={{ top: 10, right: 20, left: -10, bottom: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
              <XAxis dataKey="x" type="number" name="Laukaukset" tick={{ fill: '#6b7280', fontSize: 12 }} label={{ value: 'Laukaukset', position: 'insideBottom', offset: -5, fill: '#9ca3af', fontSize: 11 }} />
              <YAxis dataKey="y" type="number" name="xG" tick={{ fill: '#6b7280', fontSize: 12 }} label={{ value: 'xG', angle: -90, position: 'insideLeft', fill: '#9ca3af', fontSize: 11 }} />
              <Tooltip content={<CustomScatterTooltip />} />
              <Scatter
                data={scatterData.filter((d) => d.team === 'home')}
                name={homeName}
                fill="#0d9488"
                opacity={0.8}
              />
              <Scatter
                data={scatterData.filter((d) => d.team === 'away')}
                name={awayName}
                fill="#f43f5e"
                opacity={0.8}
              />
            </ScatterChart>
          </ResponsiveContainer>
          <div className="flex gap-4 mt-1 text-xs text-gray-500 justify-center">
            <span><span className="inline-block w-3 h-3 rounded-full bg-teal-500 mr-1 align-middle" />{homeName}</span>
            <span><span className="inline-block w-3 h-3 rounded-full bg-rose-500 mr-1 align-middle" />{awayName}</span>
          </div>
        </div>

        {/* Corsi% bar */}
        <div>
          <h3 className="text-sm text-gray-500 font-medium mb-3">Corsi% (top pelaajat, min. 3 laukausta)</h3>
          {corsiPlayers.length > 0 ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={corsiPlayers} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={{ fill: '#6b7280', fontSize: 11 }} unit="%" />
                <YAxis dataKey="name" type="category" tick={{ fill: '#6b7280', fontSize: 11 }} width={36} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v) => `${v}%`}
                />
                <ReferenceLine x={50} stroke="#d1d5db" strokeDasharray="4 4" />
                <Bar dataKey="value" radius={[0, 3, 3, 0]}>
                  {corsiPlayers.map((entry, i) => (
                    <Cell key={i} fill={entry.team === 'home' ? '#0d9488' : '#f43f5e'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="text-gray-400 text-sm mt-4">Ei tarpeeksi Corsi-dataa</div>
          )}
        </div>

        {/* xG Impact bar */}
        <div className="lg:col-span-2">
          <h3 className="text-sm text-gray-500 font-medium mb-3">xG-vaikutus (xGF vs xGA pelaajan jääajalla)</h3>
          {xgImpact.length > 0 ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={xgImpact} margin={{ top: 0, right: 20, left: 10, bottom: 30 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
                <XAxis dataKey="name" tick={{ fill: '#6b7280', fontSize: 11 }} angle={-45} textAnchor="end" />
                <YAxis tick={{ fill: '#6b7280', fontSize: 11 }} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload?.length) {
                      const d = payload[0]?.payload
                      return (
                        <div className="bg-white border border-gray-200 rounded-lg p-2 text-xs text-gray-800 shadow-sm">
                          <div className="font-bold">{d?.playerName} ({d?.name})</div>
                          <div className="text-gray-500 text-[10px] mb-1">{d?.team === 'home' ? homeName : awayName}</div>
                          <div>xGF ({d?.team === 'home' ? homeName : awayName}): {d?.xGF > 0 ? `+${d?.xGF}` : d?.xGF}</div>
                          <div>xGA ({d?.team === 'home' ? awayName : homeName}): {d?.xGA}</div>
                          <div className="font-semibold mt-1">Erotus: {d?.diff > 0 ? `+${d?.diff}` : d?.diff}</div>
                        </div>
                      )
                    }
                    return null
                  }}
                />
                <ReferenceLine y={0} stroke="#d1d5db" />
                <Bar dataKey="xGF" stackId="xg" fill="#0d9488" radius={[3, 3, 0, 0]} />
                <Bar dataKey="xGA" stackId="xg" fill="#f43f5e" radius={[0, 0, 3, 3]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="text-gray-400 text-sm mt-4">Ei xG-dataa</div>
          )}
          <div className="flex gap-4 mt-1 text-xs text-gray-500 justify-center">
            <span><span className="inline-block w-3 h-3 rounded-full bg-teal-500 mr-1 align-middle" />xGF ({homeName})</span>
            <span><span className="inline-block w-3 h-3 rounded-full bg-rose-500 mr-1 align-middle" />xGA ({awayName})</span>
          </div>
        </div>

        {/* TOI bar */}
        <div className="lg:col-span-2">
          <h3 className="text-sm text-gray-500 font-medium mb-3">Jääaika top-pelaajat (min)</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={toiPlayers} margin={{ top: 0, right: 20, left: 10, bottom: 30 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
              <XAxis dataKey="name" tick={{ fill: '#6b7280', fontSize: 11 }} angle={-45} textAnchor="end" />
              <YAxis tick={{ fill: '#6b7280', fontSize: 11 }} unit=" min" />
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload?.length) {
                    const d = payload[0]?.payload
                    return (
                      <div className="bg-white border border-gray-200 rounded-lg p-2 text-xs text-gray-800 shadow-sm">
                        <div className="font-bold">{d?.playerName} ({d?.name})</div>
                        <div className="text-gray-500 text-[10px] mb-1">{d?.team === 'home' ? homeName : awayName}</div>
                        <div>Jääaika: {Math.floor(d?.timeRaw / 60)}:{String(d?.timeRaw % 60).padStart(2, '0')} min</div>
                      </div>
                    )
                  }
                  return null
                }}
              />
              <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                {toiPlayers.map((entry, i) => (
                  <Cell key={i} fill={entry.team === 'home' ? '#0d9488' : '#f43f5e'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="flex gap-4 mt-1 text-xs text-gray-500 justify-center">
            <span><span className="inline-block w-3 h-3 rounded-full bg-teal-500 mr-1 align-middle" />{homeName}</span>
            <span><span className="inline-block w-3 h-3 rounded-full bg-rose-500 mr-1 align-middle" />{awayName}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
