import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { Place, TripInput } from '../api/types'
import { localInputValue } from '../lib/format'
import { useTripStore } from '../state/tripStore'
import { PlaceInput } from './PlaceInput'

const INTERVALS = [10, 25, 50] as const
type Interval = (typeof INTERVALS)[number]

export function TripForm() {
  const { trip, setTrip } = useTripStore()
  const [origin, setOrigin] = useState<Place | null>(null)
  const [destination, setDestination] = useState<Place | null>(null)
  const [departure, setDeparture] = useState(() => localInputValue(new Date(Date.now() + 30 * 60_000)))
  const [load, setLoad] = useState('35000')
  const [interval, setInterval] = useState<Interval>(25)

  // A trip opened from a shared link fills the form, so "plan again" is one click.
  useEffect(() => {
    if (!trip) return
    const o = trip.plan.request
    setOrigin({ label: trip.origin_label, lon: o.origin[0], lat: o.origin[1] })
    setDestination({ label: trip.destination_label, lon: o.destination[0], lat: o.destination[1] })
    setLoad(String(trip.load_lbs))
    setInterval(trip.interval_miles as Interval)
    const dep = new Date(trip.departure)
    if (dep.getTime() > Date.now()) setDeparture(localInputValue(dep))
  }, [trip])

  const plan = useMutation({
    mutationFn: (input: TripInput) => api.planTrip(input),
    onSuccess: (t) => {
      setTrip(t)
      window.history.replaceState(null, '', `?trip=${t.id}`)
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
          <label htmlFor="departure" className="label">Departure</label>
          <input id="departure" type="datetime-local" className="field num px-2"
            min={localInputValue(now)} max={localInputValue(max)}
            value={departure} onChange={(e) => setDeparture(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="load" className="label">Load weight, lb</label>
          <input id="load" type="number" min={0} max={200000} step={500} className="field num"
            value={load} onChange={(e) => setLoad(e.target.value)} required />
        </div>
      </div>
      <fieldset>
        <legend className="label">Weather checkpoint every</legend>
        <div className="flex">
          {INTERVALS.map((n, i) => (
            <button key={n} type="button" aria-pressed={interval === n} onClick={() => setInterval(n)}
              className={`btn num flex-1 ${i ? '-ml-px' : ''}`}>
              {n} mi
            </button>
          ))}
        </div>
      </fieldset>
      <button type="submit" disabled={!ready || plan.isPending} className="btn-primary">
        {plan.isPending ? <>Checking routes and forecasts <span className="dots-busy" /></> : 'Find the safest route'}
      </button>
      {plan.error && <p role="alert" className="text-sm text-bad">{(plan.error as Error).message}</p>}
    </form>
  )
}
