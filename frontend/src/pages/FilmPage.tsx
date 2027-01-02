import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router'
import { Facts, Failed, Loading, Poster } from '../components/Bits'
import { DateStrip } from '../components/DateStrip'
import { Times } from '../components/Times'
import { formatDate, hasOpened } from '../lib/format'
import { useDay, useRoomLight, useTitle } from '../lib/hooks'
import { queries } from '../lib/queries'
import type { Cinema, Film } from '../lib/types'
import { NotFoundPage } from './NotFoundPage'

export function FilmPage() {
  const { slug } = useParams()
  const films = useQuery(queries.films)
  const cinemas = useQuery(queries.cinemas)
  const film = films.data?.find((candidate) => candidate.slug === slug)
  useRoomLight(film?.theme)
  useTitle(film?.title ?? 'Film')

  if (films.error) return <Failed error={films.error} retry={films.refetch} />
  if (!films.data) return <Loading what="film" />
  if (!film) return <NotFoundPage />
  const released = hasOpened(film.releaseDate)

  return (
    <div className="film">
      <div className="film-poster"><Poster film={film} sizes="(min-width: 56rem) 24rem, 40vw" morph eager /></div>
      <h1>{film.title}</h1>
      <div className="film-lead">
        {film.tagline && <p className="tagline">{film.tagline}</p>}
        <Facts film={film} />
        {!released && <p className="opens">In cinemas from <strong>{formatDate(film.releaseDate, { weekday: 'long', day: 'numeric', month: 'long' })}</strong></p>}
      </div>
      <div className="film-about">
        <p className="synopsis">{film.synopsis}</p>
        <dl className="credits">
          {film.director && <div><dt>Director</dt><dd>{film.director}</dd></div>}
          {film.cast.length > 0 && <div><dt>With</dt><dd>{film.cast.join(', ')}</dd></div>}
        </dl>
      </div>
      {released && cinemas.data?.[0] && <FilmTimes film={film} cinemas={cinemas.data} timezone={cinemas.data[0].timezone} />}
    </div>
  )
}

function FilmTimes({ film, cinemas, timezone }: { film: Film; cinemas: Cinema[]; timezone: string }) {
  const [date, setDate] = useDay(timezone)
  const listings = useQuery({ ...queries.listings(date), placeholderData: (previous) => previous })
  const times = listings.data?.filter((listing) => listing.filmId === film.id) ?? []
  return (
    <section className="film-times" aria-labelledby="times">
      <h2 id="times">Choose a time</h2>
      <DateStrip timezone={timezone} value={date} onChange={setDate} />
      {listings.error ? <Failed error={listings.error} retry={listings.refetch} /> : !listings.data ? <Loading what="times" /> : (
        <div data-stale={listings.isPlaceholderData || undefined}>
          {times.length === 0 && <p>No more showings that day. Try another day.</p>}
          {cinemas.map((cinema) => {
            const here = times.filter((listing) => listing.cinemaId === cinema.id)
            return here.length > 0 && (
              <div className="film-cinema" key={cinema.id}>
                <h3>{cinema.name}</h3>
                <Times listings={here} timezone={cinema.timezone} />
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
