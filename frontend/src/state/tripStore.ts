import { create } from 'zustand'
import type { Trip } from '../api/types'

/** A checkpoint on a route. `from` says who asked, so the map only flies when the list asked. */
export interface CheckpointRef {
  route: number
  index: number
  from?: 'map' | 'list'
}

interface TripState {
  trip: Trip | null
  selectedRoute: number | null
  forecastHour: number
  showHeatmap: boolean
  focus: CheckpointRef | null // clicked: map flies there, table row scrolls into view
  hover: CheckpointRef | null // pointed at in the risk profile or table: ring on the map
  setTrip: (trip: Trip | null) => void
  selectRoute: (index: number) => void
  setForecastHour: (h: number) => void
  toggleHeatmap: () => void
  setFocus: (c: CheckpointRef | null) => void
  setHover: (c: CheckpointRef | null) => void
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
  focus: null,
  hover: null,
  setTrip: (trip) =>
    set({
      trip,
      selectedRoute: trip ? trip.plan.recommended_index : null,
      forecastHour: trip ? departureHour(trip) : 0,
      focus: null,
      hover: null,
    }),
  selectRoute: (selectedRoute) =>
    set((s) => ({ selectedRoute, focus: s.focus?.route === selectedRoute ? s.focus : null })),
  setForecastHour: (forecastHour) => set({ forecastHour }),
  toggleHeatmap: () => set((s) => ({ showHeatmap: !s.showHeatmap })),
  setFocus: (focus) => set(focus ? { focus, selectedRoute: focus.route } : { focus }),
  setHover: (hover) => set({ hover }),
}))
