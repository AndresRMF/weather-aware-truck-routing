import { create } from 'zustand'
import type { Heatmap, Trip } from '../api/types'

/** A checkpoint on a route. `from` says who asked, so the map only flies when the list asked. */
export interface CheckpointRef {
  route: number
  index: number
  from?: 'map' | 'list'
}

interface TripState {
  trip: Trip | null
  heatmap: Heatmap | null // loaded after the plan, see useHeatmap
  selectedRoute: number | null
  forecastHour: number
  showHeatmap: boolean
  focus: CheckpointRef | null // clicked: map flies there, table row scrolls into view
  hover: CheckpointRef | null // pointed at in the risk profile or table: ring on the map
  setTrip: (trip: Trip | null) => void
  setHeatmap: (heatmap: Heatmap | null) => void
  selectRoute: (index: number) => void
  setForecastHour: (h: number) => void
  toggleHeatmap: () => void
  setFocus: (c: CheckpointRef | null) => void
  setHover: (c: CheckpointRef | null) => void
}

/** The slider's window: hour 0 and length. Older saved plans only have it inside the heatmap. */
export function forecastWindow(trip: Trip): { base_time: string; hours: number } {
  return trip.plan.forecast ?? trip.plan.heatmap ?? { base_time: trip.plan.generated_at, hours: 48 }
}

/** Hours from the forecast base to the departure, clamped to the slider range. */
export function departureHour(trip: Trip): number {
  const { base_time, hours } = forecastWindow(trip)
  const dep = new Date(trip.departure).getTime()
  return Math.min(hours, Math.max(0, Math.ceil((dep - new Date(base_time).getTime()) / 3_600_000)))
}

export const useTripStore = create<TripState>((set) => ({
  trip: null,
  heatmap: null,
  selectedRoute: null,
  forecastHour: 0,
  showHeatmap: true,
  focus: null,
  hover: null,
  setTrip: (trip) =>
    set({
      trip,
      heatmap: trip?.plan?.heatmap ?? null,
      selectedRoute: trip ? trip.plan.recommended_index : null,
      forecastHour: trip ? departureHour(trip) : 0,
      focus: null,
      hover: null,
    }),
  setHeatmap: (heatmap) => set({ heatmap }),
  selectRoute: (selectedRoute) =>
    set((s) => ({ selectedRoute, focus: s.focus?.route === selectedRoute ? s.focus : null })),
  setForecastHour: (forecastHour) => set({ forecastHour }),
  toggleHeatmap: () => set((s) => ({ showHeatmap: !s.showHeatmap })),
  setFocus: (focus) => set(focus ? { focus, selectedRoute: focus.route } : { focus }),
  setHover: (hover) => set({ hover }),
}))
