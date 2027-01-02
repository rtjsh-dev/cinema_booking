import { useQuery } from '@tanstack/react-query'
import type { CSSProperties } from 'react'
import { Link } from 'react-router'
import { Failed, Loading } from '../components/Bits'
import { Countdown } from '../components/Countdown'
import { Held } from '../components/Held'
import { Theatre } from '../components/Theatre'
import { SmallTicket, Ticket } from '../components/Ticket'
import { formatTime, formatWhen, hasOpened, isUpcoming } from '../lib/format'
import { scrollBehavior, useChoice, useTitle } from '../lib/hooks'
import { queries } from '../lib/queries'
import type { Booking, User } from '../lib/types'

/** People who come late still need their ticket, so it stays on top until the film is over. */
const isOver = ({ showtime, film }: Booking) => Date.parse(showtime.startsAt) + film.runtimeMin * 60_000 < Date.now()

export function BookingsPage({ user }: { user: User }) {
  useTitle('My tickets')
  const { data: bookings, error, refetch } = useQuery(queries.bookings(user.id))
  const { data: films } = useQuery(queries.films)
  const [asked, choose] = useChoice('ticket')
  if (!bookings) return error ? <Failed error={error} retry={refetch} /> : <Loading what="tickets" />

  const filmOf = (booking: Booking | undefined) => films?.find(({ slug }) => slug === booking?.film.slug)
  const soonest = bookings.toSorted((a, b) => a.showtime.startsAt.localeCompare(b.showtime.startsAt))
  const unpaid = soonest.filter((booking) => booking.status === 'pending' && isUpcoming(booking.showtime.startsAt))
  const valid = soonest.filter((booking) => booking.status === 'confirmed' && !isOver(booking))
  const front = valid.find(({ id }) => id === asked) ?? valid[0]
  const others = valid.filter((booking) => booking !== front)
  const earlier = bookings.filter((booking) => !unpaid.includes(booking) && !valid.includes(booking))

  function pick(id: string) {
    choose(id, { viewTransition: true })
    window.scrollTo({ top: 0, behavior: scrollBehavior() })
  }

  return (
    <Theatre
      film={filmOf(front ?? unpaid[0]) ?? films?.find(({ listed, releaseDate }) => listed && hasOpened(releaseDate))}
      above={
        <>
          {unpaid.map((booking) => (
            <div className="unpaid-seats" key={booking.id}>
              <Countdown expiresAt={booking.expiresAt} totalMinutes={10} label={`left to pay for ${booking.film.title}`} onEnd={refetch} />
              <Link className="button solid" to={`/bookings/${booking.id}`} viewTransition>Finish paying</Link>
            </div>
          ))}
          <h1>{front ? <Headline booking={front} /> : 'No films coming up'}</h1>
        </>
      }
    >
      {front ? (
        <>
          <Held key={front.id}><Ticket booking={front} film={filmOf(front)} linked /></Held>
          <Link className="link" to={`/bookings/${front.id}`} state={{ printed: true }} viewTransition>Download, share or cancel</Link>
        </>
      ) : (
        <div className="no-tickets"><p>Your next ticket goes here.</p><Link className="button solid" to="/" viewTransition>See what’s on</Link></div>
      )}
      {others.length > 0 && (
        <section>
          <h2>Your other tickets</h2>
          <ul className="hand" style={{ '--count': others.length } as CSSProperties}>
            {others.map((booking, index) => (
              <li key={booking.id} style={{ '--from-middle': index - (others.length - 1) / 2 } as CSSProperties}>
                <SmallTicket booking={booking} film={filmOf(booking)} onPick={() => pick(booking.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {earlier.length > 0 && (
        <section>
          <h2>Earlier</h2>
          <ul className="used-tickets">{earlier.map((booking) => <li key={booking.id}><SmallTicket booking={booking} film={filmOf(booking)} /></li>)}</ul>
        </section>
      )}
    </Theatre>
  )
}

function Headline({ booking: { showtime: { startsAt, cinema } } }: { booking: Booking }) {
  const time = formatTime(startsAt, cinema.timezone)
  return isUpcoming(startsAt) ? <>{formatWhen(startsAt, cinema.timezone)} <span>at {time}</span></> : <>Started <span>at {time}</span></>
}
