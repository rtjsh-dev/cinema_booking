import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useNavigation } from 'react-router'
import { useSession } from '../lib/api'
import { useOnline } from '../lib/hooks'
import { loadAhead, queries } from '../lib/queries'
import { Icon } from './Icon'

export function Layout() {
  const session = useSession()
  const navigation = useNavigation()
  const online = useOnline()
  const { data: cinemas } = useQuery(queries.cinemas)
  const { data: films } = useQuery(queries.films)
  const userId = session.user?.id
  // If this fails, those pages ask again and say what is wrong.
  useEffect(() => {
    if (userId) loadAhead(userId).catch(() => undefined)
  }, [userId])

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      {navigation.state === 'loading' && <div className="progress" role="status" aria-label="Loading page" />}
      <header className="site-header">
        <Link to="/" className="wordmark" viewTransition>
          <svg viewBox="0 0 32 20" aria-hidden="true"><path d="M1 4h11v12H1z" fill="currentColor" /><path className="beam" d="M12 7l19-7v20l-19-7z" /></svg>
          TicketReel
        </Link>
        {/* On a phone this is the bar at the bottom of the screen. */}
        <nav className="site-nav" aria-label="Main">
          <NavLink to="/" end viewTransition><Icon name="film" />What’s on</NavLink>
          <NavLink to="/bookings" viewTransition><Icon name="ticket" />My tickets</NavLink>
          {session.user?.role === 'admin' && <NavLink to="/admin" viewTransition><Icon name="schedule" />Schedule</NavLink>}
          {session.status === 'out'
            ? <NavLink to="/login" viewTransition><Icon name="person" />Log in</NavLink>
            : <NavLink to="/account" viewTransition><Icon name="person" />Account</NavLink>}
        </nav>
      </header>
      {!online && <p className="offline" role="status">You are offline. Times and seats may have changed.</p>}
      <main id="main" tabIndex={-1}><Outlet /></main>
      <footer className="site-footer">
        {cinemas?.map((cinema) => (
          <address key={cinema.id}><strong>{cinema.name}</strong><br />{cinema.address}<br />{cinema.city}</address>
        ))}
        <div className="small-print">
          {/* TMDB asks for its logo and this exact sentence. */}
          {films?.some((film) => film.posterUrl.startsWith('/tmdb/')) && (
            <p className="credit">
              <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer"><img src="/icons/tmdb.svg" alt="The Movie Database" width={96} /></a>
              This product uses the TMDB API but is not endorsed or certified by TMDB.
            </p>
          )}
          <p className="made-by">Made by <a className="link" href="https://github.com/rtjsh-dev" target="_blank" rel="noreferrer">Rajesh</a></p>
        </div>
      </footer>
      <ScrollRestoration />
    </>
  )
}
