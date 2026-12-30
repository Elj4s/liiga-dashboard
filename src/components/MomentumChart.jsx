import { useId, useMemo, useState } from 'react'
import '@fontsource/poppins/latin-500.css'
import '@fontsource/poppins/latin-800.css'
import { computeMomentum, getGoals, getPowerPlays } from '../utils/momentum'

// Drawing coordinates (viewBox units)
const VIEW_W = 1366, VIEW_H = 640
const PLOT_LEFT = 262, PLOT_RIGHT = 1252, PLOT_TOP = 45, PLOT_BOTTOM = 561
const ZERO = (PLOT_TOP + PLOT_BOTTOM) / 2
const HALF = ZERO - PLOT_TOP
const GAP = 9
const TAG_H = 20
const ICON = 20
const LOGO = 132

const PLOT_BG = '#2a2c2b'
const PP_BG = '#1d1d20'
const INK = '#1c1c22'
const SIDES = {
  1: { fill: '#dc3426', line: '#f0372a', tag: '#dd3127' },
  [-1]: { fill: '#d9cba4', line: '#e6dab4', tag: '#d6c89e' },
}
// Fill gets denser away from the zero line
const FILL_STOPS = [[0, 0.33], [0.25, 0.67], [0.5, 0.9], [1, 1]]

const yOf = (v) => ZERO - (v / 100) * HALF

const clock = (seconds) => {
  const s = Math.floor(seconds)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

const titleCase = (name) => (name || '').toLowerCase().replace(/(^|[\s-])\S/g, c => c.toUpperCase())

// Split a curve into runs on one side of zero, cut exactly at the zero crossings.
function splitBySide(points) {
  const runs = []
  let run = null
  points.forEach((p, i) => {
    const side = Math.sign(p.v)
    const prev = points[i - 1]
    if (run && side !== run.side) {
      const t = side === 0 ? p.t : prev.t + (p.t - prev.t) * (prev.v / (prev.v - p.v))
      run.points.push({ t, v: 0 })
      runs.push(run)
      run = side === 0 ? null : { side, points: [{ t, v: 0 }] }
    } else if (!run && side !== 0) {
      run = { side, points: [{ t: prev ? prev.t : p.t, v: 0 }] }
    }
    if (run) run.points.push(p)
  })
  if (run) runs.push(run)
  return runs
}

function statusText(game) {
  if (game.ended) {
    if (game.finishedType?.includes('WINNING_SHOT')) return 'LOPPUTULOS VL'
    if (game.finishedType?.includes('EXTENDED') || game.finishedType?.includes('OVERTIME')) return 'LOPPUTULOS JA'
    return 'LOPPUTULOS'
  }
  const period = (game.periods || []).find(p => game.gameTime >= p.startTime && game.gameTime < p.endTime)
  return period ? `${period.index}. ERÄ ${clock(game.gameTime - period.startTime)}` : 'KÄYNNISSÄ'
}

export default function MomentumChart({ shots, game, nameMap }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const [hover, setHover] = useState(null)

  const { panels, goals, powerPlays } = useMemo(() => {
    const periods = computeMomentum(shots, game)
    const width = (PLOT_RIGHT - PLOT_LEFT - GAP * (periods.length - 1)) / periods.length
    return {
      panels: periods.map((p, i) => {
        const x = PLOT_LEFT + i * (width + GAP)
        return { ...p, x, width, xOf: (t) => x + ((t - p.start) / (p.end - p.start)) * width }
      }),
      goals: getGoals(game, periods),
      powerPlays: getPowerPlays(game),
    }
  }, [shots, game])

  if (panels.length === 0) return null

  const teams = { 1: game.homeTeam, [-1]: game.awayTeam }
  const logoOf = (side) => teams[side].logos?.lightBg || teams[side].logos?.darkBg

  function handleMove(e) {
    const box = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * VIEW_W
    const panel = panels.find(p => x >= p.x && x <= p.x + p.width)
    if (!panel || panel.points.length === 0) return setHover(null)
    const t = panel.start + ((x - panel.x) / panel.width) * (panel.end - panel.start)
    const point = panel.points.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a))
    if (Math.abs(point.t - t) > 15) return setHover(null)
    const snap = ((panel.end - panel.start) / panel.width) * 6
    setHover({ panel, point, goal: goals.find(g => g.time > panel.start && g.time <= panel.end && Math.abs(g.time - t) <= snap) })
  }

  const hoverSide = hover ? Math.sign(Math.round(hover.point.v)) : 0

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-6 mb-6 shadow-sm">
      <h2 className="text-lg font-bold text-gray-900 mb-4">Momentum</h2>

      <div className="overflow-x-auto">
        <div className="min-w-[640px] rounded-lg overflow-hidden" style={{ fontFamily: "Poppins, system-ui, sans-serif" }}>
          <div
            className="flex items-center justify-between px-[5.5%] py-2.5 text-white font-medium uppercase tracking-wide border-b-4 border-[#1c56b4]"
            style={{ background: 'linear-gradient(100deg, #0a0a9c, #0b0b7a 60%, #0a0f8c)' }}
          >
            <span>{teams[1].teamName} - {teams[-1].teamName}&nbsp; {teams[1].goals ?? 0} - {teams[-1].goals ?? 0}</span>
            <span>{statusText(game)}</span>
          </div>

          <div className="relative" style={{ background: 'linear-gradient(170deg, #bdbdc6, #d3d3dc 45%, #c9c9d3)' }}>
            <svg
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              className="block w-full"
              role="img"
              aria-label={`Momentum: ${teams[1].teamName} ylhäällä, ${teams[-1].teamName} alhaalla`}
              onPointerMove={handleMove}
              onPointerDown={handleMove}
              onPointerLeave={() => setHover(null)}
            >
              <defs>
                {[1, -1].map(side => (
                  <linearGradient key={side} id={`${uid}-fill${side}`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={ZERO} y2={yOf(side * 100)}>
                    {FILL_STOPS.map(([offset, opacity]) => (
                      <stop key={offset} offset={offset} stopColor={SIDES[side].fill} stopOpacity={opacity} />
                    ))}
                  </linearGradient>
                ))}
              </defs>

              {[1, -1].map(side => (
                <image key={side} href={logoOf(side)} x={131 - LOGO / 2} y={yOf(side > 0 ? 33 : -61) - LOGO / 2} width={LOGO} height={LOGO} />
              ))}

              {[100, 50, 0, -50, -100].map(v => (
                <text key={v} x={PLOT_LEFT - 6} y={yOf(v) + 5} textAnchor="end" fontSize={16} fontWeight={500} fill="#33333b">{Math.abs(v)}</text>
              ))}

              {panels.map(panel => {
                const inPanel = powerPlays
                  .map(pp => ({ ...pp, start: Math.max(pp.start, panel.start), end: Math.min(pp.end, panel.end) }))
                  .filter(pp => pp.end > pp.start)
                const runs = splitBySide(panel.points)
                return (
                  <g key={panel.index}>
                    <rect x={panel.x} y={PLOT_TOP} width={panel.width} height={PLOT_BOTTOM - PLOT_TOP} fill={PLOT_BG} />

                    {inPanel.map((pp, i) => {
                      const x = panel.xOf(pp.start), w = panel.xOf(pp.end) - x
                      const tagY = pp.side > 0 ? PLOT_TOP - TAG_H : PLOT_BOTTOM
                      const cut = Math.min(6, w / 2)
                      return (
                        <g key={i}>
                          <rect x={x} y={pp.side > 0 ? PLOT_TOP : ZERO} width={w} height={HALF} fill={PP_BG} />
                          <path
                            d={pp.side > 0
                              ? `M${x},${tagY}h${w - cut}l${cut},${cut}v${TAG_H - cut}h${-w}z`
                              : `M${x},${tagY}h${w}v${TAG_H - cut}l${-cut},${cut}h${cut - w}z`}
                            fill={SIDES[pp.side].tag}
                          />
                          {/* Short power plays show only the part of the label that fits */}
                          <svg x={x} y={tagY} width={w} height={TAG_H}>
                            <text x={Math.max(w / 2 - 1, 14)} y={15.5} textAnchor="middle" fontSize={15} fontWeight={800} fill="white">YV</text>
                          </svg>
                        </g>
                      )
                    })}

                    {[50, -50].map(v => (
                      <line key={v} x1={panel.x} x2={panel.x + panel.width} y1={yOf(v)} y2={yOf(v)} stroke="black" strokeOpacity={0.28} />
                    ))}

                    {runs.map((run, i) => {
                      const line = run.points.map((p, j) => `${j ? 'L' : 'M'}${panel.xOf(p.t).toFixed(1)},${yOf(p.v).toFixed(1)}`).join('')
                      const lastX = panel.xOf(run.points[run.points.length - 1].t).toFixed(1)
                      return (
                        <g key={i}>
                          <path d={`${line}L${lastX},${ZERO}Z`} fill={`url(#${uid}-fill${run.side})`} />
                          <path d={line} fill="none" stroke={SIDES[run.side].line} strokeWidth={2} strokeLinejoin="round" />
                        </g>
                      )
                    })}
                    <line x1={panel.x} x2={panel.x + panel.width} y1={ZERO} y2={ZERO} stroke="#27251f" strokeWidth={2.5} />

                    {goals.filter(g => g.time > panel.start && g.time <= panel.end).map((g, i) => {
                      const x = panel.xOf(g.time)
                      return (
                        <g key={i}>
                          <line x1={x} x2={x} y1={g.side > 0 ? PLOT_TOP : ZERO + 2} y2={g.side > 0 ? ZERO - 2 : PLOT_BOTTOM} stroke="white" strokeWidth={2.2} strokeDasharray="7 4" />
                          <image href={logoOf(g.side)} x={x - ICON / 2} y={g.side > 0 ? PLOT_TOP - ICON - 1 : PLOT_BOTTOM + 1} width={ICON} height={ICON} />
                        </g>
                      )
                    })}

                    <text x={panel.x + panel.width / 2} y={PLOT_BOTTOM + 50} textAnchor="middle" fontSize={27} fontWeight={800} fill={INK}>{panel.index}. ERÄ</text>
                  </g>
                )
              })}

              {hover && (
                <g pointerEvents="none">
                  <line x1={hover.panel.xOf(hover.point.t)} x2={hover.panel.xOf(hover.point.t)} y1={PLOT_TOP} y2={PLOT_BOTTOM} stroke="white" strokeOpacity={0.45} />
                  <circle cx={hover.panel.xOf(hover.point.t)} cy={yOf(hover.point.v)} r={5} fill="white" stroke={PLOT_BG} strokeWidth={2} />
                </g>
              )}
            </svg>

            {hover && (() => {
              const x = (hover.panel.xOf(hover.point.t) / VIEW_W) * 100
              return (
                <div
                  className="absolute z-10 pointer-events-none bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs text-gray-800 shadow-lg whitespace-nowrap font-sans"
                  style={{ top: '10%', left: `${x}%`, transform: x > 60 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }}
                >
                  <div className="text-gray-500">{hover.panel.index}. erä {clock(hover.point.t - hover.panel.start)}</div>
                  <div className="font-bold text-sm">
                    {hoverSide === 0 ? 'Tasan' : `${teams[hoverSide].teamName} ${Math.abs(Math.round(hover.point.v))}`}
                  </div>
                  {hover.goal && (
                    <div className="mt-0.5">
                      Maali {clock(hover.goal.time - hover.panel.start)}: {teams[hover.goal.side].teamName}
                      {nameMap?.[hover.goal.event.scorerPlayerId] && `, ${titleCase(nameMap[hover.goal.event.scorerPlayerId])}`}
                    </div>
                  )}
                </div>
              )
            })()}
          </div>
        </div>
      </div>

      <p className="mt-3 text-xs text-gray-500 leading-snug">
        Oma arvio TV-lähetysten momentum-käyrästä, ei Wisehockeyn virallinen luku. Käyrä laskee viimeisten 5 minuutin
        laukaukset, niiden xG:n ja ylivoima-ajan, ja alkaa jokaisessa erässä nollasta.
      </p>
    </div>
  )
}
