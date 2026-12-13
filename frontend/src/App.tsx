import { useEffect, useState } from 'react'
import { api } from './api/client'
import { CheckpointTable } from './components/CheckpointTable'
import { ForecastSlider } from './components/ForecastSlider'
import { RouteList } from './components/RouteList'
import { TripForm } from './components/TripForm'
import { pounds } from './lib/format'
import { TripMap } from './map/TripMap'
import { useTripStore } from './state/tripStore'

function useTheme() {
  const [night, setNight] = useState(() => localStorage.getItem('theme') === 'night')
  useEffect(() => {
    document.documentElement.dataset.theme = night ? 'night' : 'paper'
    localStorage.setItem('theme', night ? 'night' : 'paper')
  }, [night])
  return [night, () => setNight((n) => !n)] as const
}

export default function App() {
  const { trip, setTrip } = useTripStore()
  const [night, toggleNight] = useTheme()

  // Shareable links: ?trip=<uuid> reopens a saved plan.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('trip')
    if (id) api.getTrip(id).then(setTrip).catch(() => window.history.replaceState(null, '', '/'))
  }, [setTrip])

  return (
    <div className="flex h-full flex-col md:flex-row">
      <aside className="w-full shrink-0 space-y-5 overflow-y-auto border-r border-rule px-5 py-5 md:w-[420px]">
        <header className="flex items-start">
          <h1 className="leading-[1.02] tracking-[-0.035em] text-strong">
            <span className="block text-[20px] font-light tracking-[-0.025em]">Weather-aware</span>
            <span className="block text-[32px] font-extrabold">Truck routing</span>
          </h1>
          <button type="button" onClick={toggleNight} className="btn ml-auto text-[12px]" aria-pressed={night}>
            {night ? 'Paper' : 'Night'}
          </button>
        </header>
        <p className="-mt-2 text-[13px] text-muted">
          Three truck routes, with the forecast at each checkpoint for the hour the truck gets there.
        </p>
        <TripForm />
        {trip && (
          <>
            <div className="dot-rule" />
            <p className="num text-[12.5px] text-muted">
              {trip.origin_label} → {trip.destination_label} · {pounds(trip.load_lbs)} · checkpoints every {trip.interval_miles} mi
            </p>
          </>
        )}
        <RouteList />
        <CheckpointTable />
        {!trip && (
          <p className="border border-dashed border-rule px-4 py-8 text-center text-[13px] text-muted">
            Pick an origin and a destination to compare routes.
          </p>
        )}
      </aside>
      <main className="relative h-[60vh] flex-1 md:h-full">
        <TripMap />
        <div className="pointer-events-none absolute inset-x-3 bottom-3 md:left-auto md:right-3 md:w-[460px]">
          <ForecastSlider />
        </div>
      </main>
    </div>
  )
}
