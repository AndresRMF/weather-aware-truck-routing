import type { RoutePlan } from '../api/types'
import { miles } from '../lib/format'
import { riskColor } from '../lib/risk'
import { useTripStore } from '../state/tripStore'

const DOTS = 44

/**
 * The route laid out left to right, origin → destination, one dot per ~1/44 of its length,
 * coloured by the checkpoint that covers that stretch. Pointing at a dot rings that checkpoint
 * on the map; clicking it flies there.
 */
export function RiskProfile({ route }: { route: RoutePlan }) {
  const { hover, setHover, setFocus } = useTripStore()
  const cps = route.checkpoints
  const step = route.distance_miles / DOTS

  // Each checkpoint covers the stretch between the midpoints to its neighbours.
  const owner = (mile: number) => {
    let best = 0
    for (let i = 1; i < cps.length; i++) {
      if (Math.abs(cps[i].mile - mile) < Math.abs(cps[best].mile - mile)) best = i
    }
    return best
  }
  const dots = Array.from({ length: DOTS }, (_, i) => owner((i + 0.5) * step))
  const hovered = hover?.route === route.index ? hover.index : null

  return (
    <div onMouseLeave={() => setHover(null)}>
      <div className="flex gap-[3px]" role="img"
        aria-label={`Risk along route, ${cps.map((c) => `mile ${c.mile.toFixed(0)} ${c.risk ?? 'no forecast'}`).join(', ')}`}>
        {dots.map((cpIdx, i) => {
          const c = cps[cpIdx]
          const on = hovered === c.index
          return (
            <span
              key={i}
              onMouseEnter={() => setHover({ route: route.index, index: c.index })}
              onClick={(e) => {
                e.stopPropagation()
                setFocus({ route: route.index, index: c.index, from: 'list' })
              }}
              className={`h-[6px] w-[6px] cursor-pointer rounded-full transition-transform ${on ? 'scale-[1.6]' : ''}`}
              style={{ background: riskColor(c.risk_level) }}
            />
          )
        })}
      </div>
      <div className="num mt-0.5 flex justify-between text-[10.5px] text-muted">
        <span>Origin</span>
        <span>{hovered != null ? `Mile ${cps[hovered].mile.toFixed(0)} · ${cps[hovered].risk ?? 'No forecast'}` : ''}</span>
        <span>{miles(route.distance_miles)}</span>
      </div>
    </div>
  )
}
