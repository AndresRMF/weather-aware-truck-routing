import type { RiskLabel } from '../api/types'

export const RISK_LABELS: RiskLabel[] = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

// Same order as the backend's RiskLevel (0…4); readable on the dark panel and the light map.
export const RISK_COLORS = ['#3fa66b', '#e0b100', '#f07f1e', '#d63a2f', '#9b4fc0']
export const UNKNOWN_COLOR = '#8a9096'

export function riskColor(level: number | null | undefined): string {
  return level == null ? UNKNOWN_COLOR : RISK_COLORS[level]
}

// Blue, teal and graphite: kept apart from the risk ramp (no purples, no reds).
export const ROUTE_COLORS = ['#2563eb', '#0e9aa7', '#52525b']
export const routeLetter = (i: number) => String.fromCharCode(65 + i)
