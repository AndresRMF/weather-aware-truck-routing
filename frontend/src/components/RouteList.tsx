import { dateTime, duration, miles } from '../lib/format'
import { RISK_COLORS, RISK_LABELS, ROUTE_COLORS, routeLetter } from '../lib/risk'
import { useTripStore } from '../state/tripStore'
import { RiskBar } from './RiskBar'

export function RouteList() {
  const { trip, selectedRoute, selectRoute } = useTripStore()
  if (!trip) return null
  const { plan } = trip
  const routes = [...plan.routes].sort((a, b) => a.rank - b.rank)

  return (
    <section aria-label="Route options">
      <h2 className="eyebrow mb-2">Routes, safest first</h2>
      {plan.no_travel_warning && (
        <p role="alert" className="mb-2 border border-bad px-3 py-2 text-[13px] text-bad">
          Every route crosses No Travel conditions for this load. Try a later departure.
        </p>
      )}
      <div className="border-t border-line">
        {routes.map((r, i) => {
          const rec = r.index === plan.recommended_index
          const sel = r.index === selectedRoute
          const s = r.summary
          return (
            <button key={r.index} type="button" onClick={() => selectRoute(r.index)} aria-pressed={sel}
              className={`rise block w-full border-b border-line px-3 py-3 text-left transition ${sel ? 'bg-paper2' : 'hover:bg-paper2/60'}`}
              style={{ animationDelay: `${i * 60}ms`, boxShadow: sel ? 'inset 3px 0 0 var(--ac)' : undefined }}>
              <div className="flex items-baseline gap-2">
                <span className="flex items-center gap-2 font-cond text-[18px] font-bold uppercase tracking-[0.03em] text-strong">
                  <span className="inline-block h-[10px] w-[10px] rounded-full" style={{ background: ROUTE_COLORS[r.index] }} />
                  Route {routeLetter(r.index)}
                </span>
                {rec && <span className="tag bg-accent text-sheet">Recommended</span>}
                <span className="ml-auto num text-[12px] text-muted">{miles(r.distance_miles)} · {duration(r.duration_s)}</span>
              </div>
              <div className="mt-2"><RiskBar miles={s.miles_by_level} /></div>
              <div className="num mt-1.5 flex flex-wrap gap-x-3 text-[12px] text-muted">
                <span>Arrives {dateTime(r.arrival)}</span>
                {RISK_LABELS.slice(1).map((l, k) =>
                  s.miles_by_level[l] ? (
                    <span key={l} style={{ color: RISK_COLORS[k + 1] }}>{l} {miles(s.miles_by_level[l])}</span>
                  ) : null,
                )}
                {s.max_risk === 'Low' && <span style={{ color: RISK_COLORS[0] }}>Low risk all the way</span>}
                {s.unknown_miles > 0 && <span>{miles(s.unknown_miles)} beyond forecast</span>}
              </div>
              {rec && <p className="mt-1.5 text-[12.5px] text-strong">{plan.recommendation_reason}</p>}
            </button>
          )
        })}
      </div>
    </section>
  )
}
