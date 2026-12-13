export type RiskLabel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel'

export interface Place {
  label: string
  lon: number
  lat: number
}

export interface Checkpoint {
  index: number
  lat: number
  lon: number
  mile: number
  eta: string
  covers_miles: number
  weather: { wind_mph: number; rain_in_hr: number; snow_in_hr: number } | null
  risk: RiskLabel | null
  risk_level: number | null
  drivers: string[]
}

export interface RoutePlan {
  index: number
  rank: number
  geometry: [number, number][]
  distance_miles: number
  duration_s: number
  arrival: string
  summary: {
    miles_by_level: Record<RiskLabel, number>
    average_risk: number
    max_risk: RiskLabel
    unknown_miles: number
  }
  checkpoints: Checkpoint[]
}

export interface Heatmap {
  base_time: string
  hours: number
  cells: { lat: number; lon: number; risk: (number | null)[] }[]
}

export interface DepartureOption {
  offset_hours: number
  departure: string
  route_index: number
  max_risk: RiskLabel
  max_risk_level: number
  no_travel_miles: number
  severe_miles: number
  high_miles: number
  average_risk: number
  unknown_miles: number
}

export interface DepartureScan {
  step_hours: number
  options: DepartureOption[]
  suggestion: DepartureOption | null
}

export interface Plan {
  request: {
    origin: [number, number]
    destination: [number, number]
    departure: string
    load_lbs: number
    interval_miles: number
  }
  recommended_index: number
  recommendation_reason: string
  no_travel_warning: boolean
  routes: RoutePlan[]
  departure_scan: DepartureScan
  /** Hour 0 of the forecast slider; the heatmap is computed against it. */
  forecast?: { base_time: string; hours: number }
  /** Present once fetched (GET /api/trips/<id>/heatmap/); older saved plans embed it. */
  heatmap?: Heatmap
  generated_at: string
}

export interface Trip {
  id: string
  origin_label: string
  destination_label: string
  departure: string
  load_lbs: number
  interval_miles: number
  plan: Plan
}

export interface TripInput {
  origin: Place
  destination: Place
  departure: string
  load_lbs: number
  interval_miles: 10 | 25 | 50
}
