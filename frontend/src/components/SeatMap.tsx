import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from 'react'
import { CATEGORY_NAME, formatCents, seatLabel } from '../lib/format'
import { scrollBehavior } from '../lib/hooks'
import { blockFrom } from '../lib/seating'
import type { Availability, Seat } from '../lib/types'

type SeatState = 'free' | 'held' | 'taken' | 'mine'
const SPOKEN: Record<SeatState, string> = { free: 'free', held: 'on hold', taken: 'taken', mine: 'your seat' }

/** Below this many pixels per half seat, seats are too small to tap and the map starts zoomed out. */
const TAPPABLE = 11

interface SeatButtonProps {
  seat: Seat
  state: SeatState
  column: number
  preview: boolean
  tabbable: boolean
  locked: boolean
}

// Memoised: a live update redraws only the seats that changed.
const SeatButton = memo(function SeatButton({ seat, state, column, preview, tabbable, locked }: SeatButtonProps) {
  return (
    <button
      type="button"
      className="seat"
      id={`seat-${seat.id}`}
      data-state={state}
      data-category={seat.category}
      data-preview={preview || undefined}
      style={{ gridColumn: `${column} / span 2`, gridRow: seat.y + 2, '--x': seat.x, '--row': seat.y } as CSSProperties}
      tabIndex={tabbable ? 0 : -1}
      aria-pressed={state === 'mine'}
      aria-disabled={locked || (state !== 'free' && state !== 'mine')}
      aria-label={`${seatLabel(seat)}, ${CATEGORY_NAME[seat.category].toLowerCase()}, ${formatCents(seat.priceCents)}, ${SPOKEN[state]}`}
    >
      {seat.number}
    </button>
  )
})

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/** The closest seat in the direction of the arrow key. Rows count for more than columns. */
function neighbour(seats: Seat[], from: Seat, [dx, dy]: [number, number]) {
  let best: Seat | undefined
  let bestDistance = Infinity
  for (const seat of seats) {
    const x = seat.x - from.x
    const y = seat.y - from.y
    if (dx ? y !== 0 || x * dx <= 0 : y * dy <= 0) continue
    const distance = Math.abs(y) * 1000 + Math.abs(x)
    if (distance < bestDistance) [best, bestDistance] = [seat, distance]
  }
  return best
}

interface Props {
  seats: Seat[]
  availability: Availability
  mine: string[]
  locked: boolean
  /** How many seats one click chooses */
  blockSize: number
  onPick: (seat: Seat) => void
  /** The seat under the pointer or keyboard focus */
  onPoint: (seat: Seat | undefined) => void
}

export function SeatMap({ seats, availability, mine, locked, blockSize, onPick, onPoint }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(seats[0]?.id)
  const [pointed, setPointed] = useState<Seat>()
  const [small, setSmall] = useState(false)
  const [zoomedTo, setZoomedTo] = useState<string>()

  const { minX, columns, rows, zones, byId } = useMemo(() => {
    const xs = seats.map((seat) => seat.x)
    const min = Math.min(...xs)
    const rowMap = Map.groupBy(seats, (seat) => seat.y)
    const zoneMap = Map.groupBy(seats, (seat) => seat.category)
    return {
      minX: min,
      columns: Math.max(...xs) - min + 2,
      rows: [...rowMap].map(([y, row]) => ({ y, label: row[0]!.row, from: row[0]!.x, to: row[row.length - 1]!.x })),
      zones: [...zoneMap].map(([category, zone]) => ({ category, y: Math.min(...zone.map((seat) => seat.y)), priceCents: zone[0]!.priceCents })),
      byId: new Map(seats.map((seat) => [`seat-${seat.id}`, seat])),
    }
  }, [seats])
  const lastRow = rows[rows.length - 1]?.y ?? 0

  const taken = useMemo(() => new Set(availability.taken), [availability.taken])
  const held = useMemo(() => new Set(availability.held), [availability.held])
  const stateOf = (seat: Seat): SeatState =>
    mine.includes(seat.id) ? 'mine' : taken.has(seat.id) ? 'taken' : held.has(seat.id) ? 'held' : 'free'

  const overview = small && zoomedTo === undefined
  const preview = new Set(
    pointed && !locked && !overview && stateOf(pointed) === 'free'
      ? blockFrom(seats.filter((seat) => stateOf(seat) === 'free'), pointed, blockSize).map((seat) => seat.id)
      : [],
  )

  // Two extra columns on each side hold the row letters.
  const totalColumns = columns + 4
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(() => setSmall(element.clientWidth / totalColumns < TAPPABLE))
    observer.observe(element)
    return () => observer.disconnect()
  }, [totalColumns])

  useLayoutEffect(() => {
    if (zoomedTo) document.getElementById(zoomedTo)?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [zoomedTo])

  // Keep the chosen seats in sight when something other than a tap on them chose them.
  const firstMine = mine[0]
  useLayoutEffect(() => {
    if (small && firstMine) document.getElementById(`seat-${firstMine}`)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: scrollBehavior() })
  }, [small, firstMine])

  const seatAt = (event: SyntheticEvent) => {
    const button = (event.target as HTMLElement).closest('.seat')
    return button ? byId.get(button.id) : undefined
  }

  function point(seat: Seat | undefined) {
    if (seat === pointed) return
    setPointed(seat)
    onPoint(seat)
  }

  function onClick(event: MouseEvent<HTMLElement>) {
    // On a small screen the first tap zooms in. Clicks from a keyboard or screen reader
    // (detail 0) aim at one seat precisely, so those choose it straight away.
    if (overview && event.detail > 0) {
      const { clientX, clientY } = event
      const nearest = [...event.currentTarget.querySelectorAll('.seat')]
        .map((element) => {
          const box = element.getBoundingClientRect()
          return { id: element.id, distance: Math.hypot(box.x + box.width / 2 - clientX, box.y + box.height / 2 - clientY) }
        })
        .reduce((a, b) => (b.distance < a.distance ? b : a))
      setZoomedTo(nearest.id)
      return
    }
    const seat = seatAt(event)
    if (!seat || locked || taken.has(seat.id) || (held.has(seat.id) && !mine.includes(seat.id))) return
    onPick(seat)
  }

  function onKeyDown(event: KeyboardEvent) {
    const direction = ARROWS[event.key]
    const from = seats.find((seat) => seat.id === focused)
    if (!direction || !from) return
    event.preventDefault()
    const next = neighbour(seats, from, direction)
    if (next) document.getElementById(`seat-${next.id}`)?.focus()
  }

  return (
    <div className="seat-map" data-zoom={small ? (overview ? 'out' : 'in') : undefined}>
      <div ref={scroller} className="seat-scroll">
        <div
          className="seat-plan"
          role="group"
          aria-label="Seats. Use the arrow keys to move between them."
          data-locked={locked || undefined}
          style={{ '--columns': totalColumns, '--rows': lastRow + 1 } as CSSProperties}
          onClick={onClick}
          onKeyDown={onKeyDown}
          onPointerOver={(event) => event.pointerType === 'mouse' && point(seatAt(event))}
          onPointerLeave={() => point(undefined)}
          onFocus={(event) => {
            const seat = seatAt(event)
            if (!seat) return
            setFocused(seat.id)
            if (event.target.matches(':focus-visible')) point(seat)
          }}
          onBlur={() => point(undefined)}
        >
          {zones.map((zone) => (
            <p key={zone.category} className="zone" style={{ gridRow: zone.y + 1 }}>
              {CATEGORY_NAME[zone.category]} <strong>{formatCents(zone.priceCents)}</strong>
            </p>
          ))}
          {rows.flatMap(({ y, label, from, to }) => [from - 2, to + 2].map((x) => (
            <span key={`${label}${x}`} className="row-label" style={{ gridColumn: `${x - minX + 3} / span 2`, gridRow: y + 2, '--x': x } as CSSProperties} aria-hidden="true">{label}</span>
          )))}
          {seats.map((seat) => (
            <SeatButton
              key={seat.id}
              seat={seat}
              state={stateOf(seat)}
              column={seat.x - minX + 3}
              preview={preview.has(seat.id)}
              tabbable={seat.id === focused}
              locked={locked}
            />
          ))}
        </div>
      </div>
      {small && (
        <p className="zoom">
          {overview ? 'Tap an area to zoom in' : <button className="link" onClick={() => setZoomedTo(undefined)}>Show the whole room</button>}
        </p>
      )}
    </div>
  )
}
