import { create } from 'zustand'
import type { Trip } from '../api/types'

interface TripState {
  trip: Trip | null
  selectedRoute: number | null
  forecastHour: number
  showHeatmap: boolean
  setTrip: (trip: Trip | null) => void
  selectRoute: (index: number) => void
  setForecastHour: (h: number) => void
  toggleHeatmap: () => void
}

/** Hours from the forecast base to the departure, clamped to the slider range. */
export function departureHour(trip: Trip): number {
  const base = new Date(trip.plan.heatmap.base_time).getTime()
  const dep = new Date(trip.departure).getTime()
  return Math.min(trip.plan.heatmap.hours, Math.max(0, Math.ceil((dep - base) / 3_600_000)))
}

export const useTripStore = create<TripState>((set) => ({
  trip: null,
  selectedRoute: null,
  forecastHour: 0,
  showHeatmap: true,
  setTrip: (trip) =>
    set({
      trip,
      selectedRoute: trip ? trip.plan.recommended_index : null,
      forecastHour: trip ? departureHour(trip) : 0,
    }),
  selectRoute: (selectedRoute) => set({ selectedRoute }),
  setForecastHour: (forecastHour) => set({ forecastHour }),
  toggleHeatmap: () => set((s) => ({ showHeatmap: !s.showHeatmap })),
}))
