import { dateTime } from '../lib/format'
import { RISK_COLORS, RISK_LABELS } from '../lib/risk'
import { departureHour, useTripStore } from '../state/tripStore'

export function ForecastSlider() {
  const { trip, forecastHour, setForecastHour, showHeatmap, toggleHeatmap } = useTripStore()
  if (!trip) return null
  const { base_time, hours } = trip.plan.heatmap
  const at = new Date(new Date(base_time).getTime() + forecastHour * 3_600_000)
  const dep = departureHour(trip)

  return (
    <div className="pointer-events-auto rounded-xl bg-white/95 p-3 shadow-lg backdrop-blur">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold">Corridor forecast · +{forecastHour} h · {dateTime(at.toISOString())}</span>
        <label className="flex items-center gap-1 text-slate-600">
          <input type="checkbox" checked={showHeatmap} onChange={toggleHeatmap} /> Heatmap
        </label>
      </div>
      <div className="relative mt-2">
        <input
          type="range"
          min={0}
          max={hours}
          step={1}
          value={forecastHour}
          onChange={(e) => setForecastHour(Number(e.target.value))}
          className="w-full accent-slate-900"
          aria-label="Forecast hour"
        />
        <span
          className="pointer-events-none absolute -top-1 h-2 w-0.5 bg-blue-600"
          style={{ left: `calc(${(dep / hours) * 100}% )` }}
          title="Departure"
        />
      </div>
      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
        <span>now</span>
        <button type="button" className="text-blue-700 underline" onClick={() => setForecastHour(dep)}>departure</button>
        <span>+{hours} h</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-600">
        {RISK_LABELS.map((l, i) => (
          <span key={l} className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: RISK_COLORS[i] }} />{l}
          </span>
        ))}
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full bg-slate-900" />Truck at this hour</span>
      </div>
    </div>
  )
}
