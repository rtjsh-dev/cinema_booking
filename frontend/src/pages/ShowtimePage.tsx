import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { AuthDialog } from '../components/AuthDialog'
import { Failed, Loading, Notice, ScreenShape, Spill, Still } from '../components/Bits'
import { Countdown } from '../components/Countdown'
import { Icon } from '../components/Icon'
import { PaymentChoice } from '../components/PaymentChoice'
import { SeatMap } from '../components/SeatMap'
import { SeatView } from '../components/SeatView'
import { api, ApiError, messageOf, useSession } from '../lib/api'
import { CATEGORY_NAME, formatCents, formatDay, formatTime, localDate, plural, seatLabel } from '../lib/format'
import { useLiveSeats, useRoomLight, useTitle } from '../lib/hooks'
import { queries, useFilm } from '../lib/queries'
import { bestBlock, blockFrom } from '../lib/seating'
import type { PaymentMethod, Seat, Showtime } from '../lib/types'

const PARTY_SIZES = [1, 2, 3, 4, 5, 6]

export function ShowtimePage() {
  const { showtimeId = '' } = useParams()
  const { data: showtime, error, refetch } = useQuery(queries.showtime(showtimeId))
  const film = useFilm({ id: showtime?.filmId })
  useRoomLight(film?.theme, 'seats')
  useTitle(film ? `Seats for ${film.title}` : 'Choose seats')

  if (error) return <Failed error={error} retry={refetch} />
  if (!showtime) return <Loading what="seats" />
  return <Auditorium key={showtime.id} showtime={showtime} title={film?.title ?? ''} slug={film?.slug} stillUrl={film?.stillUrl} />
}

interface Props { showtime: Showtime; title: string; slug: string | undefined; stillUrl: string | undefined }

function Auditorium({ showtime, title, slug, stillUrl }: Props) {
  const { id, seats, cinema } = showtime
  const client = useQueryClient()
  const navigate = useNavigate()
  const { user } = useSession()
  const [party, setParty] = useState(2)
  const [selected, setSelected] = useState<string[]>([])
  const [pointed, setPointed] = useState<Seat>()
  const [notice, setNotice] = useState<string>()
  const [signingIn, setSigningIn] = useState(false)
  const [method, setMethod] = useState<PaymentMethod>('test_approve')

  useLiveSeats(id)
  // The interval catches holds that ran out by themselves, which nobody announces.
  const { data: availability, error, refetch } = useQuery({ ...queries.availability(id), refetchInterval: 20_000 })
  const holdQuery = queries.hold(user?.id ?? '', id)
  const { data: hold } = useQuery({ ...holdQuery, enabled: user !== null })

  const reset = useCallback((message?: string) => {
    setNotice(message)
    if (user) client.setQueryData(queries.hold(user.id, id).queryKey, null)
    void client.invalidateQueries({ queryKey: queries.availability(id).queryKey })
  }, [client, id, user])
  const onHoldEnd = useCallback(() => reset('Your hold ran out, so the seats are free again. Choose them again to continue.'), [reset])

  function onError(cause: Error) {
    if (cause instanceof ApiError && cause.code === 'HOLD_EXPIRED') reset(cause.message)
    else setNotice(messageOf(cause))
    if (cause instanceof ApiError && cause.code === 'HOLD_EXISTS') void client.invalidateQueries({ queryKey: holdQuery.queryKey })
    void refetch()
  }

  const gone = new Set([...(availability?.taken ?? []), ...(availability?.held ?? [])])
  const chosen = seats.filter((seat) => (hold ? hold.seatIds.includes(seat.id) : selected.includes(seat.id) && !gone.has(seat.id)))
  const lost = hold ? [] : seats.filter((seat) => selected.includes(seat.id) && gone.has(seat.id))
  const total = chosen.reduce((sum, seat) => sum + seat.priceCents, 0)
  const chosenIds = chosen.map((seat) => seat.id)

  const holdSeats = useMutation({
    mutationFn: () => api.createHold(id, chosenIds),
    onSuccess: async (created) => {
      setNotice(undefined)
      // Right after logging in, an earlier "no hold yet" answer may still be on its way.
      await client.cancelQueries({ queryKey: holdQuery.queryKey })
      client.setQueryData(holdQuery.queryKey, created)
      setSelected([])
    },
    onError,
  })
  const release = useMutation({
    mutationFn: (holdId: string) => api.releaseHold(holdId),
    onSuccess: () => {
      // Free these at once, so the seats stay chosen instead of flashing as "on hold".
      client.setQueryData(queries.availability(id).queryKey, (current) =>
        current && { ...current, held: current.held.filter((seatId) => !chosenIds.includes(seatId)) })
      setSelected(chosenIds)
      setParty(chosenIds.length)
      reset()
    },
    onError,
  })
  const buy = useMutation({
    mutationFn: async (holdId: string) => {
      const booking = await api.createBooking(holdId)
      // The seats are booked from here on. If starting the payment fails, the next page offers it again.
      await api.pay(booking.id, method).catch(() => undefined)
      return booking
    },
    onSuccess: async (booking) => {
      await navigate(`/bookings/${booking.id}`, { viewTransition: true })
      client.setQueryData(holdQuery.queryKey, null)
    },
    onError,
  })
  const busy = holdSeats.isPending || release.isPending || buy.isPending

  const free = seats.filter((seat) => !gone.has(seat.id) && !chosenIds.includes(seat.id))
  // A complete group starts over, so clicking somewhere else moves everyone there.
  const missing = party - chosen.length
  const blockSize = missing > 0 ? missing : party

  function pick(seat: Seat) {
    setNotice(undefined)
    if (chosenIds.includes(seat.id)) {
      setSelected(chosenIds.filter((seatId) => seatId !== seat.id))
      return
    }
    const block = blockFrom(free, seat, blockSize).map((member) => member.id)
    setSelected(missing > 0 ? [...chosenIds, ...block] : block)
  }

  function chooseBest() {
    const best = bestBlock(seats, seats.filter((seat) => !gone.has(seat.id)), party)
    setNotice(best ? undefined : `There are no ${party} seats together any more. Choose them one by one, or try another time.`)
    if (best) setSelected(best.map((seat) => seat.id))
  }

  function changeParty(size: number) {
    setNotice(undefined)
    setParty(size)
    setSelected(chosenIds.slice(0, size))
  }

  function onSignedIn() {
    setSigningIn(false)
    // If seats were taken meanwhile, let people look at what is left before going on.
    if (chosen.length > 0 && lost.length === 0) holdSeats.mutate()
  }

  const locked = busy || Boolean(hold)
  const full = gone.size >= seats.length
  const findBest = (
    <button className={chosen.length === 0 ? 'button solid' : 'button'} disabled={locked || !availability} onClick={chooseBest}>Find the best seats</button>
  )
  return (
    <div className="auditorium">
      <div className="showing">
        <Link className="back" to={slug ? `/films/${slug}?date=${localDate(cinema.timezone, 0, showtime.startsAt)}` : '/'} viewTransition aria-label="Back to all times"><Icon name="back" /></Link>
        <div>
          <h1>{title}</h1>
          <p><span>{formatDay(showtime.startsAt, cinema.timezone)}, <strong>{formatTime(showtime.startsAt, cinema.timezone)}</strong></span> <span>{showtime.screen}, {cinema.name}</span></p>
        </div>
      </div>
      <div className="house">
        <div className="party">
          <fieldset disabled={locked}>
            <legend>How many?</legend>
            {PARTY_SIZES.map((size) => (
              <button key={size} type="button" aria-pressed={size === party} onClick={() => changeParty(size)}>{size}</button>
            ))}
          </fieldset>
        </div>
        <div className="screen" aria-hidden="true">
          {stillUrl && <><Spill url={stillUrl} /><Still url={stillUrl} sizes="(min-width: 56rem) 46rem, 90vw" /></>}
        </div>
        {availability ? (
          <SeatMap seats={seats} availability={availability} mine={chosenIds} locked={locked} blockSize={blockSize} onPick={pick} onPoint={setPointed} />
        ) : error ? <Failed error={error} retry={refetch} /> : <Loading what="seats" />}
        <ul className="legend">
          <li><span className="seat" data-state="mine" />Yours</li>
          <li><span className="seat" data-state="held" />On hold</li>
          <li><span className="seat" data-state="taken" />Taken</li>
        </ul>
      </div>

      <aside className="basket" aria-label="Your seats" data-step={hold ? 'pay' : chosen.length > 0 ? 'chosen' : undefined}>
        {!hold && <SeatView seat={pointed ?? chosen[Math.floor((chosen.length - 1) / 2)]} stillUrl={stillUrl} />}
        {notice && <Notice>{notice}</Notice>}
        {lost.length > 0 && <Notice>Someone else just took {lost.map(seatLabel).join(', ')}.</Notice>}
        {chosen.length === 0 ? (
          <>
            <p className="hint">{full ? 'This showing is full. If a seat comes free, it lights up here.' : 'Pick a spot on the map, or let us choose for you.'}</p>
            {!full && findBest}
          </>
        ) : (
          <>
            {hold && <Countdown expiresAt={hold.expiresAt} totalMinutes={5} label="to pay for these seats" onEnd={onHoldEnd} />}
            <ul className="chips" aria-label="Chosen seats">
              {chosen.map((seat) => (
                <li key={seat.id} data-category={seat.category}>
                  <strong>{seatLabel(seat)}</strong>
                  {!hold && <button aria-label={`Remove ${seatLabel(seat)}`} disabled={busy} onClick={() => pick(seat)}>×</button>}
                </li>
              ))}
            </ul>
            {!hold && missing > 0 && <p className="hint">Choose {plural(missing, 'more seat')}, or continue with {chosen.length}.</p>}
            {!hold && missing > 0 && findBest}
            <dl className="bill">
              {[...Map.groupBy(chosen, (seat) => seat.category)].map(([category, group]) => (
                <div key={category}><dt>{group.length} × {CATEGORY_NAME[category]}</dt><dd>{formatCents(group.reduce((sum, seat) => sum + seat.priceCents, 0))}</dd></div>
              ))}
              <div className="bill-total"><dt>Total</dt><dd key={total}>{formatCents(total)}</dd></div>
            </dl>
            {hold ? (
              <>
                <PaymentChoice value={method} onChange={setMethod} />
                <button className="button solid" disabled={busy} onClick={() => buy.mutate(hold.holdId)}>{buy.isPending ? 'Booking your seats' : `Pay ${formatCents(total)}`}</button>
                <button className="button" disabled={busy} onClick={() => release.mutate(hold.holdId)}>Change seats</button>
              </>
            ) : (
              <button className="button solid" disabled={busy} onClick={() => (user ? holdSeats.mutate() : setSigningIn(true))}>
                Continue with {plural(chosen.length, 'seat')}
              </button>
            )}
          </>
        )}
      </aside>
      {signingIn && <AuthDialog onClose={() => setSigningIn(false)} onDone={onSignedIn} />}
      {/* The bend of the cinema screen, seen from the seats. */}
      <ScreenShape />
    </div>
  )
}
