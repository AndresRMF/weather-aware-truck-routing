import { useEffect, useState } from 'react'

const STEPS = [
  'Finding three truck routes',
  'Placing weather checkpoints',
  'Reading hourly forecasts',
  'Scoring risk and departure times',
]
// Typical share of the total time each step takes; the server answers in one response, so the
// steps advance on a clock and the last one waits for the answer.
const AT_SECONDS = [0, 1.6, 2.2, 3.6]

export function PlanningProgress() {
  const [t, setT] = useState(0)
  useEffect(() => {
    const start = performance.now()
    const id = setInterval(() => setT((performance.now() - start) / 1000), 100)
    return () => clearInterval(id)
  }, [])
  const current = AT_SECONDS.filter((s) => t >= s).length - 1

  return (
    <ol className="space-y-1 text-[13px]" aria-live="polite">
      {STEPS.map((s, i) => (
        <li key={s} className={i < current ? 'text-muted' : i === current ? 'text-strong' : 'text-muted/50'}>
          <span className="mr-2 inline-block w-3 text-center">
            {i < current ? '✓' : i === current ? <span className="dots-busy !w-3" /> : '·'}
          </span>
          {s}
        </li>
      ))}
      <li className="num pt-1 text-[11.5px] text-muted">{t.toFixed(1)} s</li>
    </ol>
  )
}
