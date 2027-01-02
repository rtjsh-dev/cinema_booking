import { renderSVG } from 'uqr'
import { useMemo, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { formatDay, formatRuntime, formatTime } from '../lib/format'
import { paperOf } from '../lib/paper'
import type { Booking, Film } from '../lib/types'
import { Poster } from './Bits'

/** A ticket is printed in its film's colours. Its name lets it travel from one place on the site to another. */
function look(booking: Booking, film: Film | undefined) {
  const { paper, print } = film ? paperOf(film.theme) : { paper: undefined, print: undefined }
  return { '--paper': paper, '--print': print, viewTransitionName: `ticket-${booking.id}` } as CSSProperties
}

/** `linked` makes the whole ticket lead to its own page. */
export function Ticket({ booking, film, linked }: { booking: Booking; film: Film | undefined; linked?: boolean }) {
  const { showtime, seats, code } = booking
  const { cinema } = showtime
  const qr = useMemo(() => `data:image/svg+xml,${encodeURIComponent(renderSVG(code, { border: 2 }))}`, [code])
  return (
    <article className="ticket" style={look(booking, film)}>
      <div className="ticket-main">
        {film && <Poster film={film} sizes="(min-width: 40rem) 16rem, 40vw" eager />}
        <div className="ticket-body">
          <h2>{linked ? <Link to={`/bookings/${booking.id}`} state={{ printed: true }} viewTransition>{booking.film.title}</Link> : booking.film.title}</h2>
          <p>{formatDay(showtime.startsAt, cinema.timezone)}</p>
          <dl>
            <div><dt>Starts</dt><dd>{formatTime(showtime.startsAt, cinema.timezone)}</dd></div>
            <div><dt>Go to</dt><dd>{showtime.screen}</dd></div>
            <div><dt>{seats.length === 1 ? 'Seat' : 'Seats'}</dt><dd className="ticket-seats">{seats.map(({ label }) => <span key={label}>{label}</span>)}</dd></div>
          </dl>
          <p className="ticket-place">
            <strong>{cinema.name}</strong>, {cinema.address}, {cinema.city}<br />
            Rated {booking.film.certificate}, {formatRuntime(booking.film.runtimeMin)}
          </p>
        </div>
      </div>
      <div className="ticket-stub">
        <img src={qr} alt={`QR code for booking ${code}`} width={208} height={208} />
        <strong>{code}</strong>
        <span>Admits {seats.length}</span>
      </div>
    </article>
  )
}

/** A ticket among others. With `onPick` it comes to the front, without it leads to its own page. A used one has lost its stub. */
export function SmallTicket({ booking, film, onPick }: { booking: Booking; film: Film | undefined; onPick?: () => void }) {
  const { showtime, seats, status, code } = booking
  const { cinema } = showtime
  const { title } = booking.film
  return (
    <article className={onPick ? 'ticket small' : 'ticket small used'} style={look(booking, film)}>
      <div className="ticket-main">
        {film && <Poster film={film} sizes="8rem" />}
        <div className="ticket-body">
          <h3>{onPick ? <button onClick={onPick}>{title}</button> : <Link to={`/bookings/${booking.id}`} viewTransition>{title}</Link>}</h3>
          <p>{formatDay(showtime.startsAt, cinema.timezone)}{onPick && <>, <strong>{formatTime(showtime.startsAt, cinema.timezone)}</strong></>}</p>
          <p>{cinema.name}</p>
          {onPick && <p className="ticket-seats">{seats.map(({ label }) => <span key={label}>{label}</span>)}</p>}
          {status === 'cancelled' && <p><strong>Cancelled</strong></p>}
          {(status === 'expired' || status === 'pending') && <p><strong>Not paid in time</strong></p>}
        </div>
      </div>
      {onPick && <div className="ticket-stub"><strong>{code}</strong></div>}
    </article>
  )
}
