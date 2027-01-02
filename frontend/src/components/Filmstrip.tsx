import { useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import { Link } from 'react-router'
import { formatDate, localDate } from '../lib/format'
import { paperOf } from '../lib/paper'
import type { Booking, Film } from '../lib/types'
import { Still } from './Bits'

/** Enough frames to cross a wide screen, however few films someone has booked. */
const FRAMES = 4

/** Someone's films as the strip they would be: one frame for each, with a lamp behind it that follows the pointer. */
export function Filmstrip({ bookings, filmOf, onLight }: { bookings: Booking[]; filmOf: (booking: Booking) => Film | undefined; onLight: (film: Film | undefined) => void }) {
  const [lit, setLit] = useState(bookings[0])
  const film = lit && filmOf(lit)
  const strip = useRef<HTMLUListElement>(null)
  const pull = useRef({ from: 0, at: 0, moved: false })

  function follow({ currentTarget, clientX, pointerType, buttons }: PointerEvent<HTMLDivElement>) {
    // Under a finger the strip itself moves, and the lamp stays where it is.
    if (pointerType !== 'mouse') return
    const { left, width } = currentTarget.getBoundingClientRect()
    currentTarget.style.setProperty('--lamp', `${(((clientX - left) / width) * 100).toFixed(1)}%`)
    // A mouse cannot swipe, so it pulls the film along instead.
    if (buttons !== 1) return
    const { from, at } = pull.current
    if (Math.abs(clientX - from) > 5) pull.current.moved = true
    strip.current!.scrollLeft = at - (clientX - from)
  }
  function grab({ clientX }: PointerEvent) {
    pull.current = { from: clientX, at: strip.current!.scrollLeft, moved: false }
  }
  /** Letting go after pulling is not a click on the frame underneath. */
  function onClick(event: MouseEvent) {
    if (pull.current.moved) event.preventDefault()
    pull.current.moved = false
  }
  function light(booking: Booking) {
    setLit(booking)
    onLight(filmOf(booking))
  }

  return (
    <div className="light-table" style={{ '--glow': film && paperOf(film.theme).paper } as CSSProperties} onPointerMove={follow}>
      <ul ref={strip} className="strip" aria-label="Films you booked" onPointerDown={grab} onClickCapture={onClick} onDragStart={(event) => event.preventDefault()}>
        <li className="frame leader" aria-hidden="true"><span>2</span></li>
        <li className="frame leader" aria-hidden="true"><span>1</span></li>
        {bookings.map((booking) => {
          const { startsAt, cinema } = booking.showtime
          const picture = filmOf(booking)
          return (
            <li key={booking.id} className="frame" onPointerEnter={() => light(booking)}>
              <Link to={`/bookings/${booking.id}`} viewTransition onFocus={() => light(booking)}>
                {picture && <Still url={picture.stillUrl} sizes="24rem" />}
                <strong>{booking.film.title}</strong>
              </Link>
              <small>{formatDate(localDate(cinema.timezone, 0, startsAt), { day: 'numeric', month: 'short', year: 'numeric' })}</small>
            </li>
          )
        })}
        <li className="frame blank"><Link to="/" viewTransition>{bookings.length > 0 ? 'Add your next film' : 'Your first film goes here'}</Link></li>
        {Array.from({ length: Math.max(0, FRAMES - bookings.length) }, (_, index) => <li key={index} className="frame blank" aria-hidden="true" />)}
      </ul>
    </div>
  )
}
