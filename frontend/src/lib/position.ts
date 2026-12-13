import type { Checkpoint } from '../api/types'

/** Where the truck is at `when`, interpolated between checkpoints by ETA. null = not on the road. */
export function truckPositionAt(checkpoints: Checkpoint[], when: Date): [number, number] | null {
  const t = when.getTime()
  for (let i = 1; i < checkpoints.length; i++) {
    const a = checkpoints[i - 1]
    const b = checkpoints[i]
    const ta = new Date(a.eta).getTime()
    const tb = new Date(b.eta).getTime()
    if (t >= ta && t <= tb) {
      const f = tb === ta ? 0 : (t - ta) / (tb - ta)
      return [a.lon + (b.lon - a.lon) * f, a.lat + (b.lat - a.lat) * f]
    }
  }
  return null
}
