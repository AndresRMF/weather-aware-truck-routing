import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useState } from 'react'
import { api } from '../api/client'
import type { Place } from '../api/types'

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function PlaceInput({
  label, value, onChange,
}: { label: string; value: Place | null; onChange: (p: Place | null) => void }) {
  const id = useId()
  const [text, setText] = useState(value?.label ?? '')
  const [open, setOpen] = useState(false)
  const q = useDebounced(text.trim())
  const { data = [], isFetching, error } = useQuery({
    queryKey: ['geocode', q],
    queryFn: () => api.geocode(q),
    enabled: open && q.length >= 3 && q !== value?.label,
    staleTime: 5 * 60_000,
  })

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-600">{label}</label>
      <input
        id={id}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
        placeholder="City, address or ZIP"
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          if (value) onChange(null)
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && q.length >= 3 && q !== value?.label && (
        <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border border-slate-200 bg-white text-sm shadow-lg">
          {isFetching && <li className="px-3 py-2 text-slate-400">Searching…</li>}
          {error && <li className="px-3 py-2 text-red-600">{(error as Error).message}</li>}
          {!isFetching && !error && data.length === 0 && <li className="px-3 py-2 text-slate-400">No matches</li>}
          {data.map((p) => (
            <li key={`${p.lon},${p.lat}`}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left hover:bg-slate-100"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(p)
                  setText(p.label)
                  setOpen(false)
                }}
              >
                {p.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
