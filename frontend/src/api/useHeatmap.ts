import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useTripStore } from '../state/tripStore'
import { api } from './client'

/**
 * The corridor heatmap comes after the plan (it is most of the forecast points), so the routes
 * show up first. Loads it for the current trip and puts it in the store.
 */
export function useHeatmap() {
  const trip = useTripStore((s) => s.trip)
  const setHeatmap = useTripStore((s) => s.setHeatmap)
  const needed = !!trip && !trip.plan?.heatmap
  const q = useQuery({
    queryKey: ['heatmap', trip?.id],
    queryFn: () => api.getHeatmap(trip!.id),
    enabled: needed,
    staleTime: Infinity,
    retry: 1,
  })
  useEffect(() => {
    if (q.data && useTripStore.getState().trip?.id === trip?.id) setHeatmap(q.data)
  }, [q.data, trip?.id, setHeatmap])
  return { loading: needed && q.isFetching, error: q.error as Error | null }
}
