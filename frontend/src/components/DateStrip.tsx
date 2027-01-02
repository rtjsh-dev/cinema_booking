import { formatDate, localDate } from '../lib/format'
import { DAYS } from '../lib/hooks'

export function DateStrip({ timezone, value, onChange }: { timezone: string; value: string; onChange: (date: string) => void }) {
  return (
    <div className="dates" role="group" aria-label="Day">
      {Array.from({ length: DAYS }, (_, offset) => {
        const date = localDate(timezone, offset)
        return (
          <button key={date} aria-pressed={date === value} onClick={() => onChange(date)}>
            <span>{offset === 0 ? 'Today' : formatDate(date, { weekday: 'short' })}</span>
            <strong>{formatDate(date, { day: 'numeric' })}</strong>
            <span className="visually-hidden">{formatDate(date, { month: 'long' })}</span>
          </button>
        )
      })}
    </div>
  )
}
