import { dateTime, duration, miles } from '../lib/format'
import { RISK_COLORS, RISK_LABELS, ROUTE_COLORS } from '../lib/risk'
import { useTripStore } from '../state/tripStore'
import { RiskBar } from './RiskBar'

export function RouteList() {
  const { trip, selectedRoute, selectRoute } = useTripStore()
  if (!trip) return null
  const { plan } = trip
  const routes = [...plan.routes].sort((a, b) => a.rank - b.rank)

  return (
    <section className="space-y-2" aria-label="Route options">
      {plan.no_travel_warning && (
        <p role="alert" className="rounded-md bg-purple-50 p-2 text-xs text-purple-800">
          Every route crosses No Travel conditions for this load. Consider a later departure.
        </p>
      )}
      {routes.map((r) => {
        const rec = r.index === plan.recommended_index
        const sel = r.index === selectedRoute
        const s = r.summary
        return (
          <button
            key={r.index}
            type="button"
            onClick={() => selectRoute(r.index)}
            className={`w-full rounded-lg border p-3 text-left transition ${sel ? 'border-slate-900 bg-white shadow' : 'border-slate-200 bg-white/70 hover:bg-white'}`}
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <span className="inline-block h-3 w-3 rounded-full" style={{ background: ROUTE_COLORS[r.index] }} />
                Route {String.fromCharCode(65 + r.index)}
                {rec && <span className="rounded bg-green-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Recommended</span>}
              </span>
              <span className="text-xs text-slate-500">#{r.rank}</span>
            </div>
            <div className="mt-1 text-xs text-slate-600">
              {miles(r.distance_miles)} · {duration(r.duration_s)} · arrives {dateTime(r.arrival)}
            </div>
            <div className="mt-2"><RiskBar miles={s.miles_by_level} /></div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-600">
              {RISK_LABELS.slice(1).map((l, i) =>
                s.miles_by_level[l] ? (
                  <span key={l}><span style={{ color: RISK_COLORS[i + 1] }}>●</span> {l} {miles(s.miles_by_level[l])}</span>
                ) : null,
              )}
              <span>avg risk {s.average_risk.toFixed(2)}</span>
              {s.unknown_miles > 0 && <span className="text-slate-400">{miles(s.unknown_miles)} beyond forecast</span>}
            </div>
            {rec && <p className="mt-1 text-[11px] text-green-700">{plan.recommendation_reason}</p>}
          </button>
        )
      })}
    </section>
  )
}
