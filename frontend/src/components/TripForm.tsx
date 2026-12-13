import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/client'
import type { Place, TripInput } from '../api/types'
import { localInputValue } from '../lib/format'
import { useTripStore } from '../state/tripStore'
import { PlaceInput } from './PlaceInput'

const INTERVALS = [10, 25, 50] as const

export function TripForm() {
  const setTrip = useTripStore((s) => s.setTrip)
  const [origin, setOrigin] = useState<Place | null>(null)
  const [destination, setDestination] = useState<Place | null>(null)
  const [departure, setDeparture] = useState(() => localInputValue(new Date(Date.now() + 30 * 60_000)))
  const [load, setLoad] = useState('35000')
  const [interval, setInterval] = useState<(typeof INTERVALS)[number]>(25)

  const plan = useMutation({
    mutationFn: (input: TripInput) => api.planTrip(input),
    onSuccess: (trip) => {
      setTrip(trip)
      window.history.replaceState(null, '', `?trip=${trip.id}`)
    },
  })

  const ready = origin && destination && departure && load !== ''
  const now = new Date()
  const max = new Date(now.getTime() + 48 * 3_600_000)

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!origin || !destination) return
        plan.mutate({
          origin,
          destination,
          departure: new Date(departure).toISOString(),
          load_lbs: Number(load),
          interval_miles: interval,
        })
      }}
    >
      <PlaceInput label="Origin" value={origin} onChange={setOrigin} />
      <PlaceInput label="Destination" value={destination} onChange={setDestination} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="departure" className="mb-1 block text-xs font-medium text-slate-600">Departure</label>
          <input
            id="departure"
            type="datetime-local"
            className="w-full rounded-md border border-slate-300 px-2 py-2 text-sm"
            min={localInputValue(now)}
            max={localInputValue(max)}
            value={departure}
            onChange={(e) => setDeparture(e.target.value)}
            required
          />
        </div>
        <div>
          <label htmlFor="load" className="mb-1 block text-xs font-medium text-slate-600">Load weight (lb)</label>
          <input
            id="load"
            type="number"
            min={0}
            max={200000}
            step={500}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            value={load}
            onChange={(e) => setLoad(e.target.value)}
            required
          />
        </div>
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-slate-600">Weather checkpoint every</legend>
        <div className="flex gap-2">
          {INTERVALS.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={interval === n}
              onClick={() => setInterval(n)}
              className={`flex-1 rounded-md border px-3 py-1.5 text-sm ${interval === n ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white hover:bg-slate-50'}`}
            >
              {n} mi
            </button>
          ))}
        </div>
      </fieldset>
      <button
        type="submit"
        disabled={!ready || plan.isPending}
        className="w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
      >
        {plan.isPending ? 'Checking routes and forecasts…' : 'Find the safest route'}
      </button>
      {plan.error && <p role="alert" className="text-sm text-red-600">{(plan.error as Error).message}</p>}
    </form>
  )
}
