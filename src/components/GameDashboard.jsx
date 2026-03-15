import GameHeader from './GameHeader'
import PeriodBreakdown from './PeriodBreakdown'
import PlayerStatsTable from './PlayerStatsTable'
import AdvancedMetrics from './AdvancedMetrics'
import GoalieStats from './GoalieStats'
import PowerPlayStats from './PowerPlayStats'
import ShotMap from './ShotMap'
import { teamShortName } from '../utils/statsHelpers'

export default function GameDashboard({ data }) {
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
