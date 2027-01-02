import { QueryClient, queryOptions, useQuery } from '@tanstack/react-query'
import { api, ApiError } from './api'
import { tinyOf } from './pictures'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Repeating a request the server refused gives the same answer.
      retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
})

export const queries = {
  films: queryOptions({ queryKey: ['films'], queryFn: api.films, staleTime: 5 * 60_000 }),
  cinemas: queryOptions({ queryKey: ['cinemas'], queryFn: api.cinemas, staleTime: 5 * 60_000 }),
  listings: (date: string) =>
    queryOptions({ queryKey: ['listings', date], queryFn: () => api.listings(date), staleTime: 10_000 }),
  showtime: (id: string) =>
    queryOptions({ queryKey: ['showtime', id], queryFn: () => api.showtime(id), staleTime: 5 * 60_000 }),
  availability: (id: string) =>
    queryOptions({ queryKey: ['availability', id], queryFn: () => api.availability(id), staleTime: 0 }),
  // Private data is keyed by person, so nobody sees what was loaded for someone else.
  hold: (userId: string, showtimeId: string) =>
    queryOptions({ queryKey: ['me', userId, 'hold', showtimeId], queryFn: () => api.myHold(showtimeId), staleTime: 0 }),
  bookings: (userId: string) =>
    queryOptions({ queryKey: ['me', userId, 'bookings'], queryFn: api.bookings, staleTime: 0 }),
  booking: (userId: string, id: string) =>
    queryOptions({ queryKey: ['me', userId, 'booking', id], queryFn: () => api.booking(id), staleTime: 0 }),
  sales: (date: string) => queryOptions({ queryKey: ['sales', date], queryFn: () => api.sales(date), staleTime: 0 }),
  screens: queryOptions({ queryKey: ['screens'], queryFn: api.screens }),
}

/** Gets what "My tickets" and "Account" show first, before anyone opens them: the bookings, and small pictures of the latest films. */
export async function loadAhead(userId: string) {
  const [films, bookings] = await Promise.all([queryClient.fetchQuery(queries.films), queryClient.fetchQuery(queries.bookings(userId))])
  const latest = bookings.toSorted((a, b) => b.showtime.startsAt.localeCompare(a.showtime.startsAt)).map(({ film }) => film.slug)
  for (const slug of [...new Set(latest)].slice(0, 8)) {
    const film = films.find((film) => film.slug === slug)
    if (film) Object.assign(new Image(), { fetchPriority: 'high', src: tinyOf(film.stillUrl) })
  }
}

export function useFilm(match: { slug?: string; id?: string }) {
  const { data } = useQuery(queries.films)
  return data?.find((film) => film.slug === match.slug || film.id === match.id)
}
