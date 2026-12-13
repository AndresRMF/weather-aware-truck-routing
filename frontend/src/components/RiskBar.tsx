import type { RiskLabel } from '../api/types'
import { RISK_COLORS, RISK_LABELS } from '../lib/risk'

const DOTS = 40

/** The route drawn as a row of dots, each dot ≈ 1/40 of its miles, coloured by risk. */
export function RiskBar({ miles }: { miles: Record<RiskLabel, number> }) {
  const total = RISK_LABELS.reduce((s, l) => s + (miles[l] ?? 0), 0) || 1
  // Largest-remainder rounding so the dots always add up to DOTS.
  const raw = RISK_LABELS.map((l) => ((miles[l] ?? 0) / total) * DOTS)
  const counts = raw.map(Math.floor)
  let left = DOTS - counts.reduce((a, b) => a + b, 0)
  raw
    .map((r, i) => [r - Math.floor(r), i] as const)
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => { if (left-- > 0) counts[i]++ })
  const dots = counts.flatMap((n, lvl) => Array(n).fill(lvl))

  return (
    <div className="flex gap-[3px]" role="img"
      aria-label={RISK_LABELS.map((l) => `${l} ${miles[l] ?? 0} mi`).join(', ')}>
      {dots.map((lvl, i) => (
        <span key={i} className="h-[6px] w-[6px] rounded-full" style={{ background: RISK_COLORS[lvl] }} />
      ))}
    </div>
  )
}
