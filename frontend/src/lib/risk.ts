import type { RiskLabel } from '../api/types'

export const RISK_LABELS: RiskLabel[] = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

// Colour-blind-friendly-ish ramp; same order as the backend's RiskLevel (0…4).
export const RISK_COLORS = ['#16a34a', '#eab308', '#f97316', '#dc2626', '#7e22ce']
export const UNKNOWN_COLOR = '#94a3b8'

export function riskColor(level: number | null | undefined): string {
  return level == null ? UNKNOWN_COLOR : RISK_COLORS[level]
}

export const ROUTE_COLORS = ['#2563eb', '#0891b2', '#7c3aed']
