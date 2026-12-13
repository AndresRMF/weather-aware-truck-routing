import { useIsMutating, useMutation } from '@tanstack/react-query'
import { useTripStore } from '../state/tripStore'
import { api } from './client'
import type { TripInput } from './types'

const KEY = ['plan-trip']

/** Plan a trip and make it the current one (form and departure advisor share this). */
export function usePlanTrip() {
  const setTrip = useTripStore((s) => s.setTrip)
  return useMutation({
    mutationKey: KEY,
    mutationFn: (input: TripInput) => api.planTrip(input),
    onSuccess: (t) => {
      setTrip(t)
      window.history.replaceState(null, '', `?trip=${t.id}`)
    },
  })
}

export const useIsPlanning = () => useIsMutating({ mutationKey: KEY }) > 0
