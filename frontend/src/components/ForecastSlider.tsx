import { dateTime } from '../lib/format'
import { RISK_COLORS, RISK_LABELS } from '../lib/risk'
import { useHeatmap } from '../api/useHeatmap'
import { departureHour, forecastWindow, useTripStore } from '../state/tripStore'

export function ForecastSlider() {
  const { trip, heatmap, forecastHour, setForecastHour, showHeatmap, toggleHeatmap } = useTripStore()
  const { loading, error } = useHeatmap()
  if (!trip) return null
  const { base_time, hours } = forecastWindow(trip)
  const at = new Date(new Date(base_time).getTime() + forecastHour * 3_600_000)
  const dep = departureHour(trip)

  return (
    <div className="pointer-events-auto border-t-[3px] border-accent bg-paper px-4 py-3 shadow-[0_6px_18px_#0004]">
      <div className="flex items-baseline gap-3">
        <span className="eyebrow">Corridor forecast</span>
        <span className="num font-cond text-[18px] font-bold text-strong">+{forecastHour} h</span>
        <span className="num text-[13px] text-ink">{dateTime(at.toISOString())}</span>
        <label className="ml-auto flex items-center gap-1.5 text-[12.5px] text-muted">
          {loading ? (
            <>Loading heatmap <span className="dots-busy" /></>
          ) : error ? (
            <span className="text-bad" title={error.message}>Heatmap unavailable</span>
          ) : (
            <><input type="checkbox" checked={showHeatmap} onChange={toggleHeatmap} disabled={!heatmap} /> Heatmap</>
          )}
        </label>
      </div>
      <div className="relative mt-2">
        <input type="range" min={0} max={hours} step={1} value={forecastHour}
          onChange={(e) => setForecastHour(Number(e.target.value))}
          className="w-full" aria-label="Forecast hour" />
        <span className="pointer-events-none absolute -top-1.5 h-2.5 w-0.5 bg-strong"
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
          <span className="inline-block h-[9px] w-[9px] rounded-full bg-accent" />Truck at this hour
        </span>
      </div>
    </div>
  )
}
