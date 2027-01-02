import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Failed, Loading, Notice } from '../components/Bits'
import { Filmstrip } from '../components/Filmstrip'
import { api, messageOf } from '../lib/api'
import { formatDay, formatRuntime, hasOpened, isUpcoming, plural } from '../lib/format'
import { useRoomLight, useTitle } from '../lib/hooks'
import { iris } from '../lib/iris'
import { queries, queryClient } from '../lib/queries'
import type { Booking, Film, User } from '../lib/types'

/** The value that comes up most, if anything comes up more than once. */
function favourite(values: string[]) {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  const [top] = [...counts].sort((a, b) => b[1] - a[1])
  return top && top[1] > 1 ? top[0] : undefined
}

export function AccountPage({ user }: { user: User }) {
  useTitle('Your account')
  const navigate = useNavigate()
  const { data: bookings, error, refetch } = useQuery(queries.bookings(user.id))
  const { data: films } = useQuery(queries.films)
  const reset = useMutation({ mutationFn: () => api.forgotPassword(user.email) })
  const exit = useRef<HTMLButtonElement>(null)
  const [lit, setLit] = useState<Film>()

  const filmOf = (booking: Booking) => films?.find(({ slug }) => slug === booking.film.slug)
  const booked = (bookings ?? []).filter(({ status }) => status === 'confirmed').sort((a, b) => b.showtime.startsAt.localeCompare(a.showtime.startsAt))
  useRoomLight((lit ?? (booked[0] && filmOf(booked[0])) ?? films?.find(({ listed, releaseDate }) => listed && hasOpened(releaseDate)))?.theme, 'dark')

  async function logOut() {
    // Leaving first, because this page sends people without an account to log in.
    await iris('closes', exit.current, () => navigate('/', { flushSync: true }))
    await api.logout()
    queryClient.removeQueries({ queryKey: ['me'] })
  }

  if (!bookings) return error ? <Failed error={error} retry={refetch} /> : <Loading what="your account" />
  const [name, domain] = user.email.split(/@(?=[^@]*$)/)
  const count = new Set(booked.map(({ film }) => film.slug)).size
  const minutes = booked.reduce((sum, { film }) => sum + film.runtimeMin, 0)
  const next = booked.findLast(({ showtime }) => isUpcoming(showtime.startsAt))
  const row = favourite(booked.flatMap(({ seats }) => [...new Set(seats.map(({ label }) => label.replace(/\d+$/, '')))]))
  const cinema = favourite(booked.map(({ showtime }) => showtime.cinema.name))

  return (
    <div className="account">
      <h1>{count > 0 ? <>{plural(count, 'film')}, <span>{plural(Math.round(minutes / 60), 'hour')} in the dark</span></> : 'Your story starts here'}</h1>
      <Filmstrip bookings={booked} filmOf={filmOf} onLight={setLit} />
      {/* Set like the credits at the end of a film: what on the left of the middle, who on the right. */}
      <dl className="end-credits">
        <div><dt>Starring</dt><dd className="email">{name}<wbr />@{domain}<small>Your tickets are sent here</small></dd></div>
        {minutes > 0 && <div><dt>Running time</dt><dd>{formatRuntime(minutes)}</dd></div>}
        {row && <div><dt>Favourite row</dt><dd>{row}</dd></div>}
        {cinema && <div><dt>Filmed on location at</dt><dd>{cinema}</dd></div>}
        {next && <div><dt>Coming next</dt><dd><Link to={`/bookings/${next.id}`} viewTransition>{next.film.title}</Link>, {formatDay(next.showtime.startsAt, next.showtime.cinema.timezone)}</dd></div>}
      </dl>
      {reset.error && <Notice>{messageOf(reset.error)}</Notice>}
      {reset.isSuccess && <p role="status">We emailed you a link to choose a new password. It works for 30 minutes.</p>}
      <div className="account-actions">
        {!reset.isSuccess && <button className="button" disabled={reset.isPending} onClick={() => reset.mutate()}>Change password</button>}
        <button ref={exit} className="button" onClick={() => void logOut()}>Log out</button>
      </div>
    </div>
  )
}
