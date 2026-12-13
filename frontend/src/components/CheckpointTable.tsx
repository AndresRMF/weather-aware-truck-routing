import { dateTime } from '../lib/format'
import { riskColor, routeLetter } from '../lib/risk'
import { useTripStore } from '../state/tripStore'

export function CheckpointTable() {
  const { trip, selectedRoute } = useTripStore()
  const route = trip?.plan.routes.find((r) => r.index === selectedRoute)
  if (!route) return null
  return (
    <section aria-label="Checkpoints">
      <h2 className="eyebrow mb-2">Checkpoints on route {routeLetter(route.index)}</h2>
      <div className="max-h-80 overflow-auto">
        <table className="num w-full border-collapse text-[12.5px]">
          <thead className="sticky top-0 bg-paper text-left text-muted">
            <tr className="border-b border-rule">
              <th className="py-1.5 pr-3 font-medium">Mile</th>
              <th className="py-1.5 pr-3 font-medium">ETA</th>
              <th className="py-1.5 pr-3 font-medium">Wind</th>
              <th className="py-1.5 pr-3 font-medium">Rain</th>
              <th className="py-1.5 pr-3 font-medium">Snow</th>
              <th className="py-1.5 font-medium">Risk</th>
            </tr>
          </thead>
          <tbody>
            {route.checkpoints.map((c) => (
              <tr key={c.index} className="border-b border-line text-ink">
                <td className="py-1.5 pr-3 text-strong">{c.mile.toFixed(0)}</td>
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
        <p className="mt-1 text-[11.5px] text-muted">Wind in mph · rain and snow in in/h</p>
      </div>
    </section>
  )
}
