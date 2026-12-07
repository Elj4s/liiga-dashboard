import { useState, useEffect, useRef, useMemo } from 'react'
import { MODELED_CONFIDENCE } from '../utils/xgModel'

// Liiga API shot coordinate space: X 0–1024, Y 0–514 (board-to-board).
// Matches the native resolution of the Liiga.fi rink background image (1024×514 px).
const SHOT_X_MAX = 1024
const SHOT_Y_MAX = 514

// European rink: 60m × 30m → viewBox 200 × 100 (aspect ratio 2:1)
const RINK_W = 200, RINK_H = 100

// Goal lines at 4m from end boards: 4/60 * 200 = 13.3
const GL = 13.3

// Board-to-board mapping, then clamp so no shots appear behind the goal line.
function toRink(shot, homeTeamId) {
  let x = (shot.shotX / SHOT_X_MAX) * RINK_W
  let y = (shot.shotY / SHOT_Y_MAX) * RINK_H

  // Flip 180° so home always attacks RIGHT
  const needsFlip = homeTeamId === shot.rightTeam
  if (needsFlip) {
    x = RINK_W - x
    y = RINK_H - y
  }

  // Clamp X to goal lines (don't show shots behind the net)
  x = Math.max(GL, Math.min(RINK_W - GL, x))

  return { x, y }
}

function getPeriodInfo(gameTime) {
  if (gameTime <= 1200) return { period: 1, periodTime: gameTime }
  if (gameTime <= 2400) return { period: 2, periodTime: gameTime - 1200 }
  if (gameTime <= 3600) return { period: 3, periodTime: gameTime - 2400 }
  return { period: 'JA', periodTime: gameTime - 3600 }
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60)
  const s = String(Math.floor(seconds % 60)).padStart(2, '0')
  return `${m}:${s}`
}

const EVENT_FI = {
  GOAL: 'Maali',
  GOALIE_BLOCKED: 'Torjuttu',
  MISSED: 'Ohi',
  PLAYER_BLOCKED: 'Blokattu',
}

const SPEEDS = [
  { label: 'Hidas', value: 1 },
  { label: 'Normaali', value: 6 },
  { label: 'Nopea', value: 30 },
]

function IceRink({ homeName, awayName }) {
  // European rink (60m × 30m) in 200×100 SVG coordinate space
  // Goal lines: 4m from ends → 4/60*200 = 13.3
  // Blue lines: 22.86m from ends (IIHF) → 22.86/60*200 = 76.2
  // Face-off circles in zone: ~10m from ends → 10/60*200 = 33.3
  return (
    <g>
      {/* Ice */}
      <rect x={0} y={0} width={200} height={100} fill="#def0f7" rx={14} ry={14} />
      <rect x={0} y={0} width={200} height={100} fill="none" stroke="#9ec8de" strokeWidth={0.5} rx={14} ry={14} />

      {/* Face-off circles (zone) */}
      {[33, 167].map(cx =>
        [25, 75].map(cy => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={15} fill="none" stroke="#a8c8da" strokeWidth={0.4} />
        ))
      )}

      {/* Center circle */}
      <circle cx={100} cy={50} r={15} fill="none" stroke="#a8c8da" strokeWidth={0.4} />

      {/* Blue lines — IIHF: 22.86m from end boards → 22.86/60*200 ≈ 76.2 */}
      <line x1={76.2} y1={0} x2={76.2} y2={100} stroke="#4a90d9" strokeWidth={1.2} />
      <line x1={123.8} y1={0} x2={123.8} y2={100} stroke="#4a90d9" strokeWidth={1.2} />

      {/* Center line */}
      <line x1={100} y1={0} x2={100} y2={100} stroke="#cc4040" strokeWidth={0.7} />

      {/* Goal lines */}
      <line x1={13} y1={5} x2={13} y2={95} stroke="#cc4040" strokeWidth={0.5} />
      <line x1={187} y1={5} x2={187} y2={95} stroke="#cc4040" strokeWidth={0.5} />

      {/* Creases — IIHF: 2.44m wide at goal line, 1.83m deep */}
      <path d="M 13 46 L 15 46 A 4 4 0 0 1 15 54 L 13 54 Z"
        fill="#b8d8f0" stroke="#4a90d9" strokeWidth={0.4} />
      <path d="M 187 46 L 185 46 A 4 4 0 0 0 185 54 L 187 54 Z"
        fill="#b8d8f0" stroke="#4a90d9" strokeWidth={0.4} />

      {/* Goals */}
      <rect x={9} y={46.5} width={4} height={7} fill="none" stroke="#555" strokeWidth={0.6} />
      <rect x={187} y={46.5} width={4} height={7} fill="none" stroke="#555" strokeWidth={0.6} />

      {/* Center dot */}
      <circle cx={100} cy={50} r={1} fill="#cc4040" />

      {/* Team labels */}
      <text x={6} y={8} fontSize={4} fill="#94a3b8" fontWeight="600">{awayName}</text>
      <text x={194} y={8} fontSize={4} fill="#94a3b8" fontWeight="600" textAnchor="end">{homeName}</text>
    </g>
  )
}

// Scale shot radius by xG value (if available)
function xgRadius(xG, base) {
  if (xG == null) return base
  // Map xG 0..0.5+ to radius multiplier 0.8..2.2
  const scale = 0.8 + Math.min(xG, 0.5) * 2.8
  return base * scale
}

function ShotDot({ shot, color, rinkPos, onMouseEnter, onMouseLeave }) {
  const { x, y } = rinkPos
  const isGoal = shot.eventType === 'GOAL'
  const isMissed = shot.eventType === 'MISSED'
  const isBlocked = shot.eventType === 'PLAYER_BLOCKED'

  const handlers = {
    onMouseEnter: (e) => onMouseEnter(shot, e),
    onMouseLeave: onMouseLeave,
    style: { cursor: 'pointer' },
  }

  if (isGoal) {
    const r = xgRadius(shot.xG, 2.5)
    return (
      <g {...handlers}>
        <circle cx={x} cy={y} r={r} fill={color} stroke="white" strokeWidth={0.6} opacity={0.95} />
        <circle cx={x} cy={y} r={r + 1.5} fill="none" stroke={color} strokeWidth={0.5} opacity={0.5} />
      </g>
    )
  }
  if (isMissed) {
    const s = xgRadius(shot.xG, 2)
    return (
      <g {...handlers} opacity={0.55}>
        <line x1={x - s} y1={y - s} x2={x + s} y2={y + s} stroke={color} strokeWidth={0.8} />
        <line x1={x + s} y1={y - s} x2={x - s} y2={y + s} stroke={color} strokeWidth={0.8} />
      </g>
    )
  }
  if (isBlocked) {
    const s = xgRadius(shot.xG, 1.8)
    return (
      <rect
        x={x - s} y={y - s} width={s * 2} height={s * 2}
        fill="none" stroke={color} strokeWidth={0.7} opacity={0.6}
        {...handlers}
      />
    )
  }
  // GOALIE_BLOCKED
  const r = xgRadius(shot.xG, 2.2)
  return (
    <circle cx={x} cy={y} r={r} fill="none" stroke={color} strokeWidth={0.7} opacity={0.75} {...handlers} />
  )
}

const PERIOD_RANGES = {
  1: [0, 1200],
  2: [1200, 2400],
  3: [2400, 3600],
  JA: [3600, Infinity],
}

export default function ShotMap({ shots, homeTeamId, awayTeamId, homeName, awayName, nameMap }) {
  const maxTime = useMemo(() => {
    const maxShot = shots.length > 0 ? Math.max(...shots.map(s => s.gameTime)) : 0
    if (maxShot <= 1200) return 1200
    if (maxShot <= 2400) return 2400
    if (maxShot <= 3600) return 3600
    return Math.ceil(maxShot / 300) * 300
  }, [shots])

  const hasOT = maxTime > 3600

  const [currentTime, setCurrentTime] = useState(maxTime)
  const [isPlaying, setIsPlaying] = useState(false)
  const [speedIndex, setSpeedIndex] = useState(1)
  const [tooltip, setTooltip] = useState(null)
  const [selectedPeriod, setSelectedPeriod] = useState(null) // null = all (slider mode)
  const [selectedPlayer, setSelectedPlayer] = useState(null) // null = all players
  const intervalRef = useRef(null)
  const svgRef = useRef(null)

  // Build player list grouped by team
  const playersByTeam = useMemo(() => {
    const map = {}
    for (const s of shots) {
      if (!map[s.shooterId]) {
        map[s.shooterId] = { id: s.shooterId, teamId: s.shootingTeamId }
      }
    }
    const players = Object.values(map).map(p => ({
      ...p,
      name: nameMap?.[p.id] || `#${p.id}`,
    }))
    const sortByName = (a, b) => a.name.localeCompare(b.name, 'fi')
    return {
      home: players.filter(p => p.teamId === homeTeamId).sort(sortByName),
      away: players.filter(p => p.teamId === awayTeamId).sort(sortByName),
    }
  }, [shots, nameMap, homeTeamId, awayTeamId])

  // Reset timeline to show all shots when a new game loads
  useEffect(() => {
    setCurrentTime(maxTime)
    setSelectedPeriod(null)
    setSelectedPlayer(null)
    setIsPlaying(false)
  }, [maxTime])

  const speed = SPEEDS[speedIndex].value

  function handlePeriodSelect(period) {
    setIsPlaying(false)
    if (period === null) {
      setSelectedPeriod(null)
      setCurrentTime(maxTime)
    } else if (period === selectedPeriod) {
      // Deselect — back to full slider mode
      setSelectedPeriod(null)
      setCurrentTime(maxTime)
    } else {
      setSelectedPeriod(period)
      // Set slider to end of that period so all shots are visible
      const [, end] = PERIOD_RANGES[period]
      setCurrentTime(Math.min(end, maxTime))
    }
  }

  useEffect(() => {
    if (isPlaying) {
      const sliderMax = selectedPeriod ? Math.min(PERIOD_RANGES[selectedPeriod][1], maxTime) : maxTime
      intervalRef.current = setInterval(() => {
        setCurrentTime(t => {
          if (t >= sliderMax) {
            setIsPlaying(false)
            return sliderMax
          }
          return t + speed
        })
      }, 100)
    } else {
      clearInterval(intervalRef.current)
    }
    return () => clearInterval(intervalRef.current)
  }, [isPlaying, speed, maxTime, selectedPeriod])

  const visibleShots = useMemo(() => {
    let filtered = shots
    if (selectedPlayer) {
      filtered = filtered.filter(s => s.shooterId === selectedPlayer)
    }
    if (selectedPeriod) {
      const [start, end] = PERIOD_RANGES[selectedPeriod]
      return filtered.filter(s => s.gameTime > start && s.gameTime <= Math.min(currentTime, end))
    }
    return filtered.filter(s => s.gameTime <= currentTime)
  }, [shots, currentTime, selectedPeriod, selectedPlayer])

  const { period, periodTime } = getPeriodInfo(currentTime)

  function handleShotEnter(shot, e) {
    const svgRect = svgRef.current?.getBoundingClientRect()
    if (!svgRect) return
    setTooltip({
      shot,
      x: e.clientX - svgRect.left,
      y: e.clientY - svgRect.top,
    })
  }

  function handleShotLeave() {
    setTooltip(null)
  }

  const homeVisible = visibleShots.filter(s => s.shootingTeamId === homeTeamId)
  const awayVisible = visibleShots.filter(s => s.shootingTeamId === awayTeamId)
  const homeCount = homeVisible.length
  const awayCount = awayVisible.length
  const homeXG = homeVisible.reduce((sum, s) => sum + (s.xG || 0), 0)
  const awayXG = awayVisible.reduce((sum, s) => sum + (s.xG || 0), 0)
  const hasAnyXG = visibleShots.some(s => s.xG != null)
  const xgShots = visibleShots.filter(s => s.xG != null)
  const modeledCount = xgShots.filter(s => s.xGConfidence === MODELED_CONFIDENCE).length
  const measuredCount = xgShots.length - modeledCount

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <h2 className="text-lg font-bold text-gray-900 mb-4">Laukaisukartta</h2>

      {/* Rink SVG — European 2:1 aspect ratio */}
      <div className="relative w-full mb-3" ref={svgRef}>
        <svg viewBox={`0 0 ${RINK_W} ${RINK_H}`} className="w-full" style={{ display: 'block' }}>
          <IceRink homeName={homeName} awayName={awayName} />
          {visibleShots.map((shot, i) => {
            const isHome = shot.shootingTeamId === homeTeamId
            const rinkPos = toRink(shot, homeTeamId)
            return (
              <ShotDot
                key={i}
                shot={shot}
                rinkPos={rinkPos}
                color={isHome ? '#0d9488' : '#f43f5e'}
                onMouseEnter={handleShotEnter}
                onMouseLeave={handleShotLeave}
              />
            )
          })}
        </svg>

        {/* Floating tooltip */}
        {tooltip && (() => {
          const { shot } = tooltip
          const { period: sp, periodTime: spt } = getPeriodInfo(shot.gameTime)
          const shooterName = nameMap?.[shot.shooterId]
          const isHome = shot.shootingTeamId === homeTeamId
          return (
            <div
              className="absolute z-10 bg-white border border-gray-200 rounded-lg p-2 text-xs text-gray-800 shadow-md pointer-events-none"
              style={{ left: tooltip.x + 8, top: tooltip.y - 8, maxWidth: 160 }}
            >
              {shooterName && (
                <div className="font-bold text-sm leading-tight mb-0.5">{
                  shooterName.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')
                }</div>
              )}
              <div className="text-gray-500 mb-1">{isHome ? homeName : awayName}</div>
              <div>{EVENT_FI[shot.eventType] ?? shot.eventType}</div>
              {shot.xG != null && (
                <div className="mt-0.5">
                  <span className="text-teal-600 font-semibold">xG: {shot.xG.toFixed(2)}</span>
                  {shot.xGConfidence != null && (
                    shot.xGConfidence === MODELED_CONFIDENCE ? (
                      <span className="ml-1.5 text-[10px] font-medium px-1 py-0.5 rounded bg-blue-100 text-blue-700">
                        Mallinnettu
                      </span>
                    ) : (
                      <span className={`ml-1.5 text-[10px] font-medium px-1 py-0.5 rounded ${
                        shot.xGConfidence >= 1 ? 'bg-green-100 text-green-700' :
                        shot.xGConfidence >= 0.5 ? 'bg-yellow-100 text-yellow-700' :
                        'bg-red-100 text-red-700'
                      }`}>
                        Mitattu · {Math.round(shot.xGConfidence * 100)}% varma
                      </span>
                    )
                  )}
                </div>
              )}
              <div className="text-gray-400 mt-0.5">
                {typeof sp === 'number' ? `Erä ${sp}` : sp} — {formatTime(spt)}
              </div>
            </div>
          )
        })()}
      </div>

      {/* Period filter + player filter */}
      <div className="flex flex-wrap items-center gap-4 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 mr-1">Erä:</span>
          <div className="flex rounded-lg border border-gray-200 overflow-hidden text-sm">
            {[
              { key: null, label: 'Kaikki' },
              { key: 1, label: '1.' },
              { key: 2, label: '2.' },
              { key: 3, label: '3.' },
              ...(hasOT ? [{ key: 'JA', label: 'JA' }] : []),
            ].map(({ key, label }) => (
              <button
                key={label}
                onClick={() => handlePeriodSelect(key)}
                className={`px-3 py-1.5 transition-colors ${selectedPeriod === key ? 'bg-teal-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500">Pelaaja:</span>
          <select
            value={selectedPlayer ?? ''}
            onChange={e => setSelectedPlayer(e.target.value ? Number(e.target.value) : null)}
            className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 text-gray-700 bg-white hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent"
          >
            <option value="">Kaikki pelaajat</option>
            {playersByTeam.home.length > 0 && (
              <optgroup label={homeName}>
                {playersByTeam.home.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')}
                  </option>
                ))}
              </optgroup>
            )}
            {playersByTeam.away.length > 0 && (
              <optgroup label={awayName}>
                {playersByTeam.away.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      </div>

      {/* Time info + shot counts */}
      <div className="flex items-center justify-between text-sm text-gray-600 mb-1">
        <span className="font-medium">
          {typeof period === 'number' ? `Erä ${period}` : period} — {formatTime(periodTime)}
        </span>
        <div className="flex gap-4 text-xs">
          <span className="text-teal-600 font-medium">{homeName}: {homeCount}{hasAnyXG ? ` (xG ${homeXG.toFixed(2)})` : ''}</span>
          <span className="text-rose-500 font-medium">{awayName}: {awayCount}{hasAnyXG ? ` (xG ${awayXG.toFixed(2)})` : ''}</span>
          <span className="text-gray-400">/ {selectedPeriod ? visibleShots.length : shots.length} yht.</span>
        </div>
      </div>

      {/* Period markers on slider */}
      <div className="relative mb-1">
        <input
          type="range"
          min={selectedPeriod ? PERIOD_RANGES[selectedPeriod][0] : 0}
          max={selectedPeriod ? Math.min(PERIOD_RANGES[selectedPeriod][1], maxTime) : maxTime}
          value={currentTime}
          onChange={e => setCurrentTime(Number(e.target.value))}
          className="w-full accent-teal-600"
        />
        <div className="flex justify-between text-[10px] text-gray-400 mt-0.5 px-0.5">
          {selectedPeriod ? (
            <>
              <span>{formatTime(PERIOD_RANGES[selectedPeriod][0])}</span>
              <span>{formatTime(Math.min(PERIOD_RANGES[selectedPeriod][1], maxTime))}</span>
            </>
          ) : (
            <>
              <span>0:00</span>
              {maxTime >= 1200 && <span style={{ position: 'absolute', left: `${(1200 / maxTime) * 100}%` }}>E2</span>}
              {maxTime >= 2400 && <span style={{ position: 'absolute', left: `${(2400 / maxTime) * 100}%` }}>E3</span>}
              {maxTime >= 3600 && <span style={{ position: 'absolute', left: `${(3600 / maxTime) * 100}%` }}>JA</span>}
              <span>{formatTime(maxTime)}</span>
            </>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2 mt-3">
        <button
          onClick={() => setIsPlaying(p => !p)}
          className="px-4 py-1.5 rounded-lg bg-teal-600 text-white text-sm font-medium hover:bg-teal-700 transition-colors"
        >
          {isPlaying ? '⏸ Tauko' : '▶ Toista'}
        </button>
        <button
          onClick={() => { setCurrentTime(selectedPeriod ? PERIOD_RANGES[selectedPeriod][0] : 0); setIsPlaying(false) }}
          className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm hover:bg-gray-200 transition-colors"
        >
          ↺
        </button>
        <div className="flex rounded-lg border border-gray-200 overflow-hidden text-sm">
          {SPEEDS.map((s, i) => (
            <button
              key={s.label}
              onClick={() => setSpeedIndex(i)}
              className={`px-3 py-1.5 transition-colors ${speedIndex === i ? 'bg-teal-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 text-xs text-gray-500">
        <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-teal-500 mr-1 align-middle" />{homeName}</span>
        <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-500 mr-1 align-middle" />{awayName}</span>
        <span>● Maali &nbsp;○ Torjuttu &nbsp;× Ohi &nbsp;□ Blokattu</span>
      </div>

      {/* xG source explanation */}
      {hasAnyXG && (
        <div className="mt-3 pt-3 border-t border-gray-100 text-xs text-gray-500 space-y-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              <span className="text-[10px] font-medium px-1 py-0.5 rounded bg-green-100 text-green-700 mr-1">Mitattu</span>
              {measuredCount} laukausta
            </span>
            <span>
              <span className="text-[10px] font-medium px-1 py-0.5 rounded bg-blue-100 text-blue-700 mr-1">Mallinnettu</span>
              {modeledCount} laukausta
            </span>
          </div>
          <p className="text-gray-400 leading-snug">
            <span className="font-medium text-gray-500">Mitattu</span>: xG laskettu ottelun aikana pelaajan xG:n muutoksesta.
            Varmuus on 100 %, kun muutokseen liittyi yksi laukaus; jos laukauksia tuli samaan aikaan useampi, ne jakavat muutoksen.{' '}
            <span className="font-medium text-gray-500">Mallinnettu</span>: arvio laukaisupaikan perusteella.
            Pelaajan laukausten xG:n summa erässä vastaa aina Liigan ilmoittamaa xG:tä.
          </p>
        </div>
      )}
    </div>
  )
}
