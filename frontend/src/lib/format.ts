import type { Seat } from './types'

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const wholeMoney = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
export const formatCents = (cents: number) => (cents % 100 === 0 ? wholeMoney : money).format(cents / 100)

// Every time shown is the time at the cinema, wherever the visitor is.
export const formatTime = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone })
export const formatDay = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone })

/** Calendar date at the cinema as YYYY-MM-DD: today, or `offset` days from then, or the day of `iso`. */
export const localDate = (timeZone: string, offset = 0, iso?: string) =>
  new Date((iso ? Date.parse(iso) : Date.now()) + offset * 86_400_000).toLocaleDateString('en-CA', { timeZone })

/** "Today", "Tomorrow", or the day itself, as seen from the cinema. */
export function formatWhen(iso: string, timeZone: string) {
  const day = localDate(timeZone, 0, iso)
  if (day === localDate(timeZone)) return 'Today'
  return day === localDate(timeZone, 1) ? 'Tomorrow' : formatDay(iso, timeZone)
}

export const hasOpened = (releaseDate: string) => releaseDate <= new Date().toLocaleDateString('en-CA')
export const isUpcoming = (startsAt: string) => Date.parse(startsAt) > Date.now()

/** For plain dates, which have no time zone. */
export const formatDate = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' })

export const formatRuntime = (minutes: number) => `${Math.floor(minutes / 60)}h ${minutes % 60}m`

export function formatRemaining(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export const seatLabel = (seat: Seat) => `${seat.row}${seat.number}`
export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`
export const CATEGORY_NAME: Record<Seat['category'], string> = { standard: 'Standard', premium: 'Premium recliner' }
