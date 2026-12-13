import { useEffect, useRef } from 'react'
import { dateTime } from '../lib/format'
import { riskColor, routeLetter } from '../lib/risk'
import { useTripStore } from '../state/tripStore'

export function CheckpointTable() {
  const { trip, selectedRoute, focus, hover, setFocus, setHover } = useTripStore()
  const body = useRef<HTMLTableSectionElement>(null)
  const route = trip?.plan.routes.find((r) => r.index === selectedRoute)

  // A checkpoint clicked on the map scrolls its row into view.
  useEffect(() => {
    if (focus?.from !== 'map' || focus.route !== selectedRoute) return
    body.current?.querySelector(`[data-cp="${focus.index}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [focus, selectedRoute])

  if (!route) return null
  const isFocus = (i: number) => focus?.route === route.index && focus.index === i
  const isHover = (i: number) => hover?.route === route.index && hover.index === i

  return (
    <section aria-label="Checkpoints">
      <h2 className="eyebrow mb-2">Checkpoints on route {routeLetter(route.index)}</h2>
      <div className="max-h-80 overflow-auto">
        <table className="num w-full border-collapse text-[12.5px]">
          <thead className="sticky top-0 z-10 bg-paper text-left text-muted">
            <tr className="border-b border-rule">
              <th className="py-1.5 pl-2 pr-3 font-medium">Mile</th>
              <th className="py-1.5 pr-3 font-medium">ETA</th>
              <th className="py-1.5 pr-3 font-medium">Wind</th>
              <th className="py-1.5 pr-3 font-medium">Rain</th>
              <th className="py-1.5 pr-3 font-medium">Snow</th>
              <th className="py-1.5 font-medium">Risk</th>
            </tr>
          </thead>
          <tbody ref={body} onMouseLeave={() => setHover(null)}>
            {route.checkpoints.map((c) => (
              <tr
                key={c.index}
                data-cp={c.index}
                tabIndex={0}
                onMouseEnter={() => setHover({ route: route.index, index: c.index })}
                onClick={() => setFocus({ route: route.index, index: c.index, from: 'list' })}
                onKeyDown={(e) => e.key === 'Enter' && setFocus({ route: route.index, index: c.index, from: 'list' })}
                className={`cursor-pointer border-b border-line text-ink outline-none transition-colors focus-visible:bg-paper2 ${
                  isFocus(c.index) ? 'bg-paper3 shadow-[inset_3px_0_0_var(--ac)]' : isHover(c.index) ? 'bg-paper2' : ''
                }`}
              >
                <td className="py-1.5 pl-2 pr-3 text-strong">{c.mile.toFixed(0)}</td>
                <td className="py-1.5 pr-3 whitespace-nowrap">{dateTime(c.eta)}</td>
                <td className="py-1.5 pr-3">{c.weather ? `${c.weather.wind_mph}` : '—'}</td>
                <td className="py-1.5 pr-3">{c.weather ? c.weather.rain_in_hr : '—'}</td>
                <td className="py-1.5 pr-3">{c.weather ? c.weather.snow_in_hr : '—'}</td>
                <td className="py-1.5 whitespace-nowrap" title={c.drivers.join(', ')}>
                  <span className="mr-1.5 inline-block h-[7px] w-[7px] rounded-full align-middle" style={{ background: riskColor(c.risk_level) }} />
                  {c.risk ?? 'No forecast'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-[11.5px] text-muted">Wind in mph · rain and snow in in/h · click a row to find it on the map</p>
      </div>
    </section>
  )
}
