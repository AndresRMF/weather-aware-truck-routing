import type { RiskLabel } from '../api/types'
import { RISK_COLORS, RISK_LABELS } from '../lib/risk'

/** Share of the route's miles at each risk level, as one stacked bar. */
export function RiskBar({ miles }: { miles: Record<RiskLabel, number> }) {
  const total = RISK_LABELS.reduce((s, l) => s + (miles[l] ?? 0), 0) || 1
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200" role="img"
      aria-label={RISK_LABELS.map((l) => `${l} ${miles[l] ?? 0} mi`).join(', ')}>
      {RISK_LABELS.map((l, i) =>
        miles[l] ? <div key={l} style={{ width: `${(miles[l] / total) * 100}%`, background: RISK_COLORS[i] }} /> : null,
      )}
    </div>
  )
}
