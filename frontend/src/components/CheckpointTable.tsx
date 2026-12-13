import { dateTime } from '../lib/format'
import { riskColor } from '../lib/risk'
import { useTripStore } from '../state/tripStore'

export function CheckpointTable() {
  const { trip, selectedRoute } = useTripStore()
  const route = trip?.plan.routes.find((r) => r.index === selectedRoute)
  if (!route) return null
  return (
    <section aria-label="Checkpoints">
      <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
        Checkpoints · Route {String.fromCharCode(65 + route.index)}
      </h2>
      <div className="max-h-72 overflow-auto rounded-md border border-slate-200 bg-white">
        <table className="w-full text-[11px]">
          <thead className="sticky top-0 bg-slate-100 text-left text-slate-600">
            <tr><th className="px-2 py-1">Mile</th><th className="px-2 py-1">ETA</th><th className="px-2 py-1">Wind / Rain / Snow</th><th className="px-2 py-1">Risk</th></tr>
          </thead>
          <tbody>
            {route.checkpoints.map((c) => (
              <tr key={c.index} className="border-t border-slate-100">
                <td className="px-2 py-1 tabular-nums">{c.mile.toFixed(0)}</td>
                <td className="px-2 py-1">{dateTime(c.eta)}</td>
                <td className="px-2 py-1 tabular-nums">
                  {c.weather ? `${c.weather.wind_mph} mph · ${c.weather.rain_in_hr} · ${c.weather.snow_in_hr} in/h` : '—'}
                </td>
                <td className="px-2 py-1">
                  <span className="inline-flex items-center gap-1" title={c.drivers.join(', ')}>
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: riskColor(c.risk_level) }} />
                    {c.risk ?? 'No forecast'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
