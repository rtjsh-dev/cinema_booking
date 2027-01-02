import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { Failed, Loading, Notice, Poster } from '../components/Bits'
import { Countdown } from '../components/Countdown'
import { Held } from '../components/Held'
import { PaymentChoice } from '../components/PaymentChoice'
import { Theatre } from '../components/Theatre'
import { Ticket } from '../components/Ticket'
import { TicketActions } from '../components/TicketActions'
import { api, messageOf } from '../lib/api'
import { formatCents, formatDay, formatTime } from '../lib/format'
import { useRoomLight, useTitle } from '../lib/hooks'
import { queries, useFilm } from '../lib/queries'
import type { Booking, PaymentMethod, User } from '../lib/types'

const waiting = (booking: Booking | undefined) =>
  booking !== undefined && (booking.payment === 'processing' || booking.payment === 'refund_pending' || booking.status === 'pending')

export function BookingPage({ user }: { user: User }) {
  const { bookingId = '' } = useParams()
  const query = queries.booking(user.id, bookingId)
  const { data: booking, error, refetch } = useQuery({
    ...query,
    refetchInterval: ({ state }) => (waiting(state.data) ? (state.data?.payment === 'processing' ? 700 : 5_000) : false),
  })
  const film = useFilm({ slug: booking?.film.slug })
  const status = booking?.status
  const paid = status === 'confirmed'
  // "My tickets" is loaded ahead, so it has to hear about a ticket that was just bought or cancelled.
  const client = useQueryClient()
  useEffect(() => {
    if (status) void client.prefetchQuery(queries.bookings(user.id))
  }, [client, status, user.id])
  useRoomLight(film?.theme, paid ? 'dark' : undefined)
  // Only a new ticket comes out of the printer. One that was picked up from "My tickets" is already there.
  const { state } = useLocation() as { state: { printed?: boolean } | null }
  useTitle(booking ? `Tickets for ${booking.film.title}` : 'Tickets')

  if (!booking) return error ? <Failed error={error} retry={refetch} /> : <Loading what="tickets" />
  if (paid) {
    return (
      <Theatre film={film} above={<h1>Enjoy the film</h1>}>
        <div className={state?.printed ? 'printer done' : 'printer'}><Held><Ticket booking={booking} film={film} /></Held></div>
        <p>Show this at the door. We also emailed it to <span className="email">{user.email}</span>.</p>
        {film && <TicketActions booking={booking} film={film} />}
        {booking.cancellable && <Cancel booking={booking} onDone={refetch} />}
      </Theatre>
    )
  }
  return (
    <div className="booking">
      {booking.payment === 'processing' && booking.status === 'pending' ? (
        <Processing />
      ) : (
        <div className="unpaid">
          <div>{booking.status === 'pending' ? <Checkout booking={booking} onChange={refetch} /> : <Closed booking={booking} />}</div>
          {film && <Poster film={film} sizes="18rem" eager />}
        </div>
      )}
    </div>
  )
}

function Summary({ booking }: { booking: Booking }) {
  const { showtime, film, seats } = booking
  return (
    <>
      <p>
        <strong>{film.title}</strong><br />
        {formatDay(showtime.startsAt, showtime.cinema.timezone)}, <strong>{formatTime(showtime.startsAt, showtime.cinema.timezone)}</strong><br />
        {showtime.screen}, {showtime.cinema.name}
      </p>
      <ul className="chips" aria-label="Seats">{seats.map((seat) => <li key={seat.label}><strong>{seat.label}</strong></li>)}</ul>
    </>
  )
}

function Processing() {
  return (
    <div className="processing" role="status">
      <span className="reel" aria-hidden="true" />
      <h1>Printing your tickets</h1>
      <p>We are waiting for the payment to go through. This takes a few seconds.</p>
    </div>
  )
}

function Checkout({ booking, onChange }: { booking: Booking; onChange: () => Promise<unknown> }) {
  const [method, setMethod] = useState<PaymentMethod>('test_approve')
  // Refetching before the mutation ends keeps the button disabled until the page shows the new state.
  const pay = useMutation({ mutationFn: () => api.pay(booking.id, method), onSettled: onChange })

  return (
    <>
      <h1>{booking.payment === 'failed' ? 'The payment did not go through' : 'Finish your booking'}</h1>
      <Summary booking={booking} />
      {booking.payment === 'failed' && <p>Your seats are still yours. Try again before the time runs out.</p>}
      <Countdown expiresAt={booking.expiresAt} totalMinutes={10} label="left to pay" onEnd={onChange} />
      {pay.error && <Notice>{messageOf(pay.error)}</Notice>}
      <PaymentChoice value={method} onChange={setMethod} />
      <div className="actions">
        <button className="button solid" disabled={pay.isPending} onClick={() => pay.mutate()}>Pay {formatCents(booking.totalCents)}</button>
        <Cancel booking={booking} onDone={onChange} />
      </div>
    </>
  )
}

function Cancel({ booking, onDone }: { booking: Booking; onDone: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false)
  const cancel = useMutation({ mutationFn: () => api.cancelBooking(booking.id), onSettled: onDone })
  const paid = booking.status === 'confirmed'
  if (!asking) return <button className={paid ? 'link' : 'button'} onClick={() => setAsking(true)}>Cancel booking</button>
  return (
    <div className="confirm">
      {cancel.error && <Notice>{messageOf(cancel.error)}</Notice>}
      <p>Give up {booking.seats.length === 1 ? 'this seat' : 'these seats'}?{paid && ` You get ${formatCents(booking.totalCents)} back.`}</p>
      <div className="actions">
        <button className="button solid" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Cancel booking</button>
        <button className="button" disabled={cancel.isPending} onClick={() => setAsking(false)}>Keep booking</button>
      </div>
    </div>
  )
}

function Closed({ booking }: { booking: Booking }) {
  return (
    <>
      <h1>{booking.status === 'expired' ? 'This booking ran out of time' : 'Booking cancelled'}</h1>
      <Summary booking={booking} />
      {booking.payment === 'refund_pending' && <p>Your refund of {formatCents(booking.totalCents)} is on its way.</p>}
      {booking.payment === 'refunded' && <p>We refunded {formatCents(booking.totalCents)}.</p>}
      <Link className="button solid" to={`/films/${booking.film.slug}`} viewTransition>See other times</Link>
    </>
  )
}
