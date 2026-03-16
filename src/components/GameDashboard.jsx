import GameHeader from './GameHeader'
import PeriodBreakdown from './PeriodBreakdown'
import PlayerStatsTable from './PlayerStatsTable'
import AdvancedMetrics from './AdvancedMetrics'
import GoalieStats from './GoalieStats'
import PowerPlayStats from './PowerPlayStats'
import ShotMap from './ShotMap'
import { teamShortName } from '../utils/statsHelpers'

export default function GameDashboard({ data, isLive, toggleLive, lastUpdated }) {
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

      {/* Live mode toggle */}
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-6 shadow-sm flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={toggleLive}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              isLive
                ? 'bg-red-500 text-white hover:bg-red-600'
                : 'bg-teal-600 text-white hover:bg-teal-700'
            }`}
          >
            {isLive ? '⏹ Lopeta live-seuranta' : '● Aloita live-seuranta'}
          </button>
          {isLive && (
            <span className="flex items-center gap-1.5 text-sm text-red-500 font-medium">
              <span className="inline-block w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              Live — päivittyy 20s välein
            </span>
          )}
        </div>
        {lastUpdated && (
          <span className="text-xs text-gray-400">
            Päivitetty: {lastUpdated.toLocaleTimeString('fi-FI')}
          </span>
        )}
      </div>

      <div className="space-y-0">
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
