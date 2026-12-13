export function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.round((seconds % 3600) / 60)
  return h ? `${h} h ${m.toString().padStart(2, '0')} min` : `${m} min`
}

const dtf = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', hour: 'numeric', minute: '2-digit',
})
export const dateTime = (iso: string) => dtf.format(new Date(iso))

export const miles = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })} mi`
export const pounds = (n: number) => `${n.toLocaleString()} lb`

/** Local datetime-local input value, never UTC (avoids "tomorrow" after 7 p.m.). */
export function localInputValue(d: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
