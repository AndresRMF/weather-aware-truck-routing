import { useEffect } from 'react'
import { api } from './api/client'
import { CheckpointTable } from './components/CheckpointTable'
import { ForecastSlider } from './components/ForecastSlider'
import { RouteList } from './components/RouteList'
import { TripForm } from './components/TripForm'
import { TripMap } from './map/TripMap'
import { pounds } from './lib/format'
import { useTripStore } from './state/tripStore'

export default function App() {
  const { trip, setTrip } = useTripStore()

  // Shareable links: ?trip=<uuid> reopens a saved plan.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('trip')
    if (id) api.getTrip(id).then(setTrip).catch(() => window.history.replaceState(null, '', '/'))
  }, [setTrip])

  return (
    <div className="flex h-full flex-col md:flex-row">
      <aside className="w-full shrink-0 space-y-4 overflow-y-auto border-r border-slate-200 bg-slate-50 p-4 md:w-[400px]">
        <header>
          <h1 className="text-lg font-bold">Weather-Aware Truck Routing</h1>
          <p className="text-xs text-slate-500">Three truck routes, forecast at each checkpoint for the hour you'll be there.</p>
        </header>
        <TripForm />
        {trip && (
          <p className="text-xs text-slate-500">
            {trip.origin_label} → {trip.destination_label} · {pounds(trip.load_lbs)} · every {trip.interval_miles} mi
          </p>
        )}
        <RouteList />
        <CheckpointTable />
      </aside>
      <main className="relative h-[60vh] flex-1 md:h-full">
        <TripMap />
        <div className="pointer-events-none absolute inset-x-3 bottom-3 md:left-auto md:right-3 md:w-[440px]">
          <ForecastSlider />
        </div>
      </main>
    </div>
  )
}
