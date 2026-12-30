import GameHeader from './GameHeader'
import PeriodBreakdown from './PeriodBreakdown'
import PlayerStatsTable from './PlayerStatsTable'
import AdvancedMetrics from './AdvancedMetrics'
import GoalieStats from './GoalieStats'
import PowerPlayStats from './PowerPlayStats'
import ShotMap from './ShotMap'
import MomentumChart from './MomentumChart'
import { teamShortName } from '../utils/statsHelpers'

export default function GameDashboard({ data, isLive, lastUpdated, gameStatus }) {
  const homeTeamId = data.home.totals.teamId
    ? Number(data.home.totals.teamId.split(':')[0])
    : null
  const awayTeamId = data.away.totals.teamId
    ? Number(data.away.totals.teamId.split(':')[0])
    : null
  const homeName = teamShortName(data.home.totals.teamId)
  const awayName = teamShortName(data.away.totals.teamId)

  return (
    <div>
      <GameHeader data={data} />

      {/* Game status indicator */}
      {(isLive || lastUpdated) && (
        <div className="bg-white border border-gray-200 rounded-xl px-4 py-3 mb-6 shadow-sm flex items-center justify-between">
          {isLive || gameStatus === 'live' ? (
            <span className="flex items-center gap-1.5 text-sm text-red-500 font-medium">
              <span className="inline-block w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              LIVE — päivittyy 20s välein
            </span>
          ) : gameStatus === 'upcoming' ? (
            <span className="text-sm text-amber-500 font-medium">Ottelu ei ole vielä alkanut</span>
          ) : (
            <span className="text-sm text-gray-400">Ottelu päättynyt</span>
          )}
          {lastUpdated && (
            <span className="text-xs text-gray-400">
              Päivitetty: {lastUpdated.toLocaleTimeString('fi-FI')}
            </span>
          )}
        </div>
      )}

      <div className="space-y-0">
        {data.shots?.length > 0 && data.game && (
          <MomentumChart shots={data.shots} game={data.game} nameMap={data.nameMap} />
        )}
        <PeriodBreakdown home={data.home} away={data.away} />
        {data.shots?.length > 0 && homeTeamId && awayTeamId && (
          <ShotMap
            shots={data.shots}
            homeTeamId={homeTeamId}
            awayTeamId={awayTeamId}
            homeName={homeName}
            awayName={awayName}
            nameMap={data.nameMap}
          />
        )}
        <PlayerStatsTable home={data.home} away={data.away} />
        <AdvancedMetrics home={data.home} away={data.away} />
        <GoalieStats home={data.home} away={data.away} />
        <PowerPlayStats home={data.home} away={data.away} />
      </div>
    </div>
  )
}
