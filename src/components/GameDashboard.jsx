import GameHeader from './GameHeader'
import PeriodBreakdown from './PeriodBreakdown'
import PlayerStatsTable from './PlayerStatsTable'
import AdvancedMetrics from './AdvancedMetrics'
import GoalieStats from './GoalieStats'
import PowerPlayStats from './PowerPlayStats'

const TABS = [
  { id: 'overview', label: 'Yhteenveto' },
  { id: 'players', label: 'Pelaajat' },
  { id: 'advanced', label: 'Edistyneet' },
  { id: 'goalies', label: 'Maalivahdit' },
  { id: 'special', label: 'Erikoistilanteet' },
]

export default function GameDashboard({ data }) {
  return (
    <div>
      <GameHeader data={data} />

      <div className="space-y-0">
        <PeriodBreakdown home={data.home} away={data.away} />
        <PlayerStatsTable home={data.home} away={data.away} />
        <AdvancedMetrics home={data.home} away={data.away} />
        <GoalieStats home={data.home} away={data.away} />
        <PowerPlayStats home={data.home} away={data.away} />
      </div>
    </div>
  )
}
