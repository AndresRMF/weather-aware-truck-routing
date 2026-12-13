import { useState } from 'react'
import { usePlanTrip, useIsPlanning } from '../api/usePlanTrip'
import type { DepartureOption } from '../api/types'
import { dateTime } from '../lib/format'
import { RISK_COLORS, routeLetter } from '../lib/risk'
import { useTripStore } from '../state/tripStore'

function describe(o: DepartureOption) {
  const parts = [
    o.no_travel_miles && `${o.no_travel_miles} mi No Travel`,
    o.severe_miles && `${o.severe_miles} mi Severe`,
    o.high_miles && `${o.high_miles} mi High`,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : `${o.max_risk} risk at worst`
}

/**
 * "What if I leave later?" One dot per departure hour: the worst risk on the best route if the
 * truck left then. The backend re-reads the already-fetched hourly forecasts, so this is free.
 */
export function DepartureAdvisor() {
  const trip = useTripStore((s) => s.trip)
  const plan = usePlanTrip()
  const planning = useIsPlanning()
  const [now] = useState(() => Date.now()) // App remounts this per trip
  if (!trip?.plan.departure_scan) return null
  const { options, suggestion } = trip.plan.departure_scan
  if (options.length < 2) return null

  const inWindow = (o: DepartureOption) => {
    const t = new Date(o.departure).getTime()
    return t > now && t < now + 48 * 3_600_000
  }
  const replan = (o: DepartureOption) => {
    const r = trip.plan.request
    plan.mutate({
      origin: { label: trip.origin_label, lon: r.origin[0], lat: r.origin[1] },
      destination: { label: trip.destination_label, lon: r.destination[0], lat: r.destination[1] },
      departure: o.departure,
      load_lbs: trip.load_lbs,
      interval_miles: trip.interval_miles as 10 | 25 | 50,
    })
  }

  return (
    <section aria-label="Departure time">
      <h2 className="eyebrow mb-2">If you leave later</h2>
      {suggestion && (
        <div className="mb-3 border-l-[3px] border-accent bg-paper2 px-3 py-2.5">
          <p className="text-[13.5px] text-strong">
            Leave <b>{suggestion.offset_hours} h later</b>, {dateTime(suggestion.departure)}, on route{' '}
            {routeLetter(suggestion.route_index)}: {describe(suggestion)}.
          </p>
          <p className="mt-0.5 text-[12.5px] text-muted">As planned now: {describe(options[0])}.</p>
          {inWindow(suggestion) && (
            <button type="button" className="btn mt-2 text-[12.5px]" disabled={planning}
              onClick={() => replan(suggestion)}>
              Plan with this departure
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-[3px]">
        {options.map((o) => {
          const sug = suggestion?.offset_hours === o.offset_hours
          return (
            <button
              key={o.offset_hours}
              type="button"
              disabled={!inWindow(o) && o.offset_hours !== 0}
              title={`+${o.offset_hours} h · ${dateTime(o.departure)} · route ${routeLetter(o.route_index)} · ${describe(o)}`}
              onClick={() => o.offset_hours !== 0 && replan(o)}
              className={`h-[9px] w-[9px] rounded-full transition-transform hover:scale-150 disabled:opacity-40 ${
                o.offset_hours === 0 ? 'outline outline-2 outline-offset-1 outline-strong' : ''
              } ${sug ? 'outline outline-2 outline-offset-1 outline-accent' : ''}`}
              style={{ background: RISK_COLORS[o.max_risk_level] }}
              aria-label={`Leave ${o.offset_hours} hours later: ${describe(o)}`}
            />
          )
        })}
      </div>
      <p className="num mt-1 text-[11.5px] text-muted">
        One dot per hour of delay, worst risk on the best route. {suggestion ? '' : 'Leaving as planned is already the safest option. '}
        Click a dot to plan that departure.
      </p>
    </section>
  )
}
