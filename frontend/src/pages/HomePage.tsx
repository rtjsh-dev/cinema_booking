import { useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Facts, Failed, Loading, Poster } from '../components/Bits'
import { DateStrip } from '../components/DateStrip'
import { Times } from '../components/Times'
import { formatDate, formatRuntime, hasOpened, localDate } from '../lib/format'
import { scrollBehavior, useChoice, useDay, useRoomLight, useTitle } from '../lib/hooks'
import { queries } from '../lib/queries'
import type { Cinema, Film } from '../lib/types'

const CINEMA_KEY = 'cinema'

export function HomePage() {
  useTitle('Now showing')
  const films = useQuery(queries.films)
  const cinemas = useQuery(queries.cinemas)
  const [slug, setSlug] = useChoice('film')
  const [cinemaId, setCinemaId] = useState(() => localStorage.getItem(CINEMA_KEY))

  const listed = films.data?.filter((film) => film.listed) ?? []
  const showing = listed.filter((film) => hasOpened(film.releaseDate))
  const soon = listed.filter((film) => !hasOpened(film.releaseDate)).reverse()
  const film = showing.find((candidate) => candidate.slug === slug) ?? showing[0]
  const cinema = cinemas.data?.find((candidate) => candidate.id === cinemaId) ?? cinemas.data?.[0]
  useRoomLight(film?.theme)

  const failed = films.error ?? cinemas.error
  if (failed) return <Failed error={failed} retry={() => Promise.all([films.refetch(), cinemas.refetch()])} />
  if (!films.data || !cinemas.data) return <Loading what="films" />
  if (!film || !cinema) return <div className="message"><p>Nothing is showing right now. Check back soon.</p></div>

  function chooseCinema(id: string) {
    localStorage.setItem(CINEMA_KEY, id)
    setCinemaId(id)
  }

  return (
    <>
      <div className="showcase">
        <Rail films={showing} current={film} onChange={setSlug} />
        <Hero film={film} cinema={cinema} />
      </div>
      <Timetable films={showing} cinema={cinema} cinemas={cinemas.data} onCinema={chooseCinema} />
      {soon.length > 0 && (
        <section className="soon" aria-labelledby="soon">
          <h2 id="soon">Coming soon</h2>
          <ul>
            {soon.map((next) => (
              <li key={next.id}>
                <Link to={`/films/${next.slug}`} viewTransition>
                  <Poster film={next} sizes="11rem" />
                  <div>
                    <h3>{next.title}</h3>
                    <p>{next.synopsis}</p>
                    <strong>From {formatDate(next.releaseDate, { day: 'numeric', month: 'long' })}</strong>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

const isWide = () => window.matchMedia('(min-width: 56rem)').matches

/** On a phone, large posters to swipe through. On a wide screen, a row of small ones to click. */
function Rail({ films, current, onChange }: { films: Film[]; current: Film; onChange: (slug: string) => void }) {
  const rail = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useLayoutEffect(() => {
    // Coming back to this page: start at the film that was chosen before.
    const chosen = rail.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (rail.current && chosen) rail.current.scrollLeft = chosen.offsetLeft + chosen.offsetWidth / 2 - rail.current.clientWidth / 2
  }, [])

  function onScroll() {
    if (!rail.current || isWide()) return
    const middle = rail.current.scrollLeft + rail.current.clientWidth / 2
    const distances = [...rail.current.querySelectorAll('button')].map((item) => Math.abs(item.offsetLeft + item.offsetWidth / 2 - middle))
    const nearest = films[distances.indexOf(Math.min(...distances))]
    if (nearest && nearest !== current) onChange(nearest.slug)
  }

  function onPress(film: Film, item: HTMLElement) {
    if (isWide()) onChange(film.slug)
    else if (film === current) void navigate(`/films/${film.slug}`, { viewTransition: true })
    else item.scrollIntoView({ inline: 'center', block: 'nearest', behavior: scrollBehavior() })
  }

  return (
    <div className="rail" role="group" aria-label="Films now showing" ref={rail} onScroll={onScroll}>
      {films.map((film) => (
        <button key={film.id} aria-pressed={film === current} onClick={(event) => onPress(film, event.currentTarget)}>
          <Poster film={film} sizes="(min-width: 56rem) 9rem, 58vw" eager={film === current} />
        </button>
      ))}
    </div>
  )
}

function Hero({ film, cinema }: { film: Film; cinema: Cinema }) {
  const today = useQuery(queries.listings(localDate(cinema.timezone)))
  const next = today.data?.filter((listing) => listing.filmId === film.id && listing.cinemaId === cinema.id).slice(0, 4) ?? []
  return (
    <section className="hero" aria-live="polite">
      {/* The key replays the entrance for every film. */}
      <div className="hero-text" key={film.id}>
        <h1>{film.title.split(' ').map((word, index) => (
          <span className="word" key={index}><span style={{ animationDelay: `${index * 70}ms` }}>{word}</span>{' '}</span>
        ))}</h1>
        {film.tagline && <p className="tagline">{film.tagline}</p>}
        <Facts film={film} />
        {next.length > 0 && (
          <div>
            <h2>Still to come today at {cinema.name}</h2>
            <Times listings={next} timezone={cinema.timezone} />
          </div>
        )}
        <Link className="button solid" to={`/films/${film.slug}`} viewTransition>About the film and all times</Link>
      </div>
      <Link className="hero-poster" key={film.slug} to={`/films/${film.slug}`} viewTransition tabIndex={-1} aria-hidden="true">
        <Poster film={film} sizes="(min-width: 56rem) 26rem, 58vw" morph eager />
      </Link>
    </section>
  )
}

interface TimetableProps { films: Film[]; cinema: Cinema; cinemas: Cinema[]; onCinema: (id: string) => void }

function Timetable({ films, cinema, cinemas, onCinema }: TimetableProps) {
  const [date, setDate] = useDay(cinema.timezone)
  const listings = useQuery({ ...queries.listings(date), placeholderData: (previous) => previous })
  const here = listings.data?.filter((listing) => listing.cinemaId === cinema.id) ?? []
  const rows = films
    .map((film) => ({ film, times: here.filter((listing) => listing.filmId === film.id) }))
    .filter(({ times }) => times.length > 0)

  return (
    <section className="timetable" aria-labelledby="whats-on">
      <div className="timetable-head">
        <h2 id="whats-on">What’s on</h2>
        <label className="cinema-select">
          <span className="visually-hidden">Cinema</span>
          <select value={cinema.id} onChange={(event) => onCinema(event.target.value)}>
            {cinemas.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <DateStrip timezone={cinema.timezone} value={date} onChange={setDate} />
      </div>
      {listings.error ? <Failed error={listings.error} retry={listings.refetch} /> : !listings.data ? <Loading what="times" /> : (
        <ul className="programme" data-stale={listings.isPlaceholderData || undefined}>
          {rows.length === 0 && <li className="message">No more films here that day. Try another day or cinema.</li>}
          {rows.map(({ film, times }) => (
            <li key={film.id}>
              <Link to={`/films/${film.slug}`} viewTransition><Poster film={film} sizes="4.5rem" /></Link>
              <div>
                <h3><Link to={`/films/${film.slug}`} viewTransition>{film.title}</Link></h3>
                <p>{film.certificate}, {formatRuntime(film.runtimeMin)}</p>
              </div>
              <Times listings={times} timezone={cinema.timezone} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
