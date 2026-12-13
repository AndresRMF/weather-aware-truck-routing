import type { RiskLabel } from '../api/types'

export const RISK_LABELS: RiskLabel[] = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

// Earthy ramp that sits on paper; same order as the backend's RiskLevel (0…4).
export const RISK_COLORS = ['#4b6a35', '#b38a2e', '#c4692a', '#a5281f', '#6b3f7a']
export const UNKNOWN_COLOR = '#9a8f84'

export function riskColor(level: number | null | undefined): string {
  return level == null ? UNKNOWN_COLOR : RISK_COLORS[level]
}

// Routes in ink, slate blue and plum: distinct from the risk ramp.
export const ROUTE_COLORS = ['#36332f', '#2f6072', '#6b5577']
export const routeLetter = (i: number) => String.fromCharCode(65 + i)
