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
  // When the value changes from outside (a loaded trip, the swap button), show its label.
  const [shown, setShown] = useState(value)
  if (value !== shown) {
    setShown(value)
    if (value) setText(value.label)
  }
  const q = useDebounced(text.trim())
  const { data = [], isFetching, error } = useQuery({
    queryKey: ['geocode', q],
    queryFn: () => api.geocode(q),
    enabled: open && q.length >= 3 && q !== value?.label,
    staleTime: 5 * 60_000,
  })
  const show = open && q.length >= 3 && q !== value?.label

  return (
    <div className="relative">
      <label htmlFor={id} className="label">{label}</label>
      <input
        id={id}
        className="field"
        placeholder="City, address or ZIP"
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          if (value) onChange(null)
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {show && (
        <ul className="absolute z-20 -mt-px max-h-64 w-full overflow-auto border border-rule bg-paper text-sm" role="listbox">
          {isFetching && <li className="px-3 py-2 text-muted"><span className="dots-busy" /> Searching</li>}
          {error && <li className="px-3 py-2 text-bad">{(error as Error).message}</li>}
          {!isFetching && !error && data.length === 0 && <li className="px-3 py-2 text-muted">No matches</li>}
          {data.map((p) => (
            <li key={`${p.lon},${p.lat}`} role="option" aria-selected={false}>
              <button
                type="button"
                className="block w-full border-t border-line px-3 py-2 text-left text-strong first:border-t-0 hover:text-accent"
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
