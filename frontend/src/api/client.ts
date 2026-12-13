import type { Heatmap, Place, Trip, TripInput } from './types'

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  const isJson = (resp.headers.get('content-type') ?? '').includes('application/json')
  const body = isJson ? await resp.json().catch(() => null) : null
  // Anything that isn't our JSON (a host's "waking up" page, a proxy error) is not a result.
  if (body === null) throw new ApiError(resp.status, { detail: WAKING })
  if (!resp.ok) throw new ApiError(resp.status, body)
  return body as T
}

const WAKING =
  'The server is waking up (free hosting sleeps when idle). Please try again in a minute.'

/** A trip must come back with its plan; refuse anything else instead of rendering half a trip. */
function checkTrip(t: Trip): Trip {
  if (!t || typeof t !== 'object' || !t.plan || !Array.isArray(t.plan.routes)) {
    throw new ApiError(502, { detail: WAKING })
  }
  return t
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
    request<Trip>('/api/trips/', { method: 'POST', body: JSON.stringify(input) }).then(checkTrip),
  getTrip: (id: string) => request<Trip>(`/api/trips/${id}/`).then(checkTrip),
  /** Wake the free backend as soon as the page opens, so the first plan doesn't pay for it. */
  wake: () => fetch(`${BASE}/healthz/`).catch(() => undefined),
  getHeatmap: (id: string) => request<Heatmap>(`/api/trips/${id}/heatmap/`),
}
