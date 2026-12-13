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
    <div className="pointer-events-auto border border-rule bg-paper/95 px-4 py-3 backdrop-blur-[2px]">
      <div className="flex items-baseline gap-3">
        <span className="text-[13px] text-muted">Corridor forecast</span>
        <span className="num text-[15px] font-bold text-strong">+{forecastHour} h</span>
        <span className="num text-[13px] text-ink">{dateTime(at.toISOString())}</span>
        <label className="ml-auto flex items-center gap-1.5 text-[12.5px] text-muted">
          <input type="checkbox" checked={showHeatmap} onChange={toggleHeatmap} /> Heatmap
        </label>
      </div>
      <div className="relative mt-2">
        <input type="range" min={0} max={hours} step={1} value={forecastHour}
          onChange={(e) => setForecastHour(Number(e.target.value))}
          className="w-full" aria-label="Forecast hour" />
        <span className="pointer-events-none absolute -top-1.5 h-2.5 w-px bg-accent"
          style={{ left: `${(dep / hours) * 100}%` }} title="Departure" />
      </div>
      <div className="num flex items-center justify-between text-[11.5px] text-muted">
        <span>Now</span>
        <button type="button" className="text-accent underline underline-offset-2" onClick={() => setForecastHour(dep)}>Departure</button>
        <span>+{hours} h</span>
      </div>
      <div className="dot-rule my-2" />
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-muted">
        {RISK_LABELS.map((l, i) => (
          <span key={l} className="flex items-center gap-1">
            <span className="inline-block h-[7px] w-[7px] rounded-full" style={{ background: RISK_COLORS[i] }} />{l}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="inline-block h-[9px] w-[9px] rounded-full border-2 border-paper bg-strong outline outline-1 outline-rule" />Truck at this hour
        </span>
      </div>
    </div>
  )
}
