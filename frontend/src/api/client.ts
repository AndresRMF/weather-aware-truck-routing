import type { Heatmap, Place, Trip, TripInput } from './types'

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  const body = await resp.json().catch(() => ({}))
  if (!resp.ok) throw new ApiError(resp.status, body)
  return body as T
}

export class ApiError extends Error {
  status: number
  body: Record<string, unknown>
  constructor(status: number, body: Record<string, unknown>) {
    super(ApiError.describe(body) || `Request failed (${status})`)
    this.status = status
    this.body = body
  }
  /** DRF errors are {field: [msg]} or {detail: msg}; flatten them into one sentence. */
  static describe(body: Record<string, unknown>): string {
    return Object.entries(body)
      .map(([k, v]) => {
        const msg = Array.isArray(v) ? v.join(' ') : typeof v === 'object' ? JSON.stringify(v) : String(v)
        return k === 'detail' || k === 'non_field_errors' ? msg : `${k}: ${msg}`
      })
      .join(' ')
  }
}

export const api = {
  geocode: (q: string) => request<Place[]>(`/api/geocode/?q=${encodeURIComponent(q)}`),
  planTrip: (input: TripInput) =>
    request<Trip>('/api/trips/', { method: 'POST', body: JSON.stringify(input) }),
  getTrip: (id: string) => request<Trip>(`/api/trips/${id}/`),
  getHeatmap: (id: string) => request<Heatmap>(`/api/trips/${id}/heatmap/`),
}
