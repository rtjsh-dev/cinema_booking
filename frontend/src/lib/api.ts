import { useSyncExternalStore } from 'react'
import type {
  Availability, Booking, Cinema, Film, Hold, Listing, PaymentMethod, SalesRow, Showtime, User,
} from './types'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong. Reload the page and try again.'

interface Options {
  method?: 'GET' | 'POST' | 'DELETE'
  body?: unknown
  idempotencyKey?: string
}

async function send<T>(path: string, { method = 'GET', body, idempotencyKey }: Options, token?: string): Promise<T> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey

  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, 'NETWORK', 'We could not reach the cinema. Check your connection and try again.')
  }
  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // A proxy answered with something other than JSON. Handled below by status.
  }
  if (response.ok) return data as T
  const error = (data as { error?: { code?: string; message?: string } } | null)?.error
  throw new ApiError(response.status, error?.code ?? 'UNKNOWN', error?.message ?? 'The cinema is not answering right now. Try again in a moment.')
}

// ---- Session ----
// The access token lives only in memory. The refresh token is a cookie scripts cannot read,
// so all we remember between visits is whether asking for a new session is worthwhile.

interface Session { accessToken: string; user: User }
type SessionState = { status: 'loading' | 'out'; user: null } | { status: 'in'; user: User }

const HINT = 'signed-in'
const listeners = new Set<() => void>()
const tabs = new BroadcastChannel('session')
let accessToken: string | undefined
let state: SessionState = { status: localStorage.getItem(HINT) ? 'loading' : 'out', user: null }

function setSession(session: Session | null) {
  accessToken = session?.accessToken
  state = session ? { status: 'in', user: session.user } : { status: 'out', user: null }
  if (session) localStorage.setItem(HINT, '1')
  else localStorage.removeItem(HINT)
  listeners.forEach((listener) => listener())
}

tabs.onmessage = () => setSession(null)

let refreshing: Promise<void> | undefined

/** One refresh at a time, also across tabs, because every refresh replaces the shared cookie. */
function refresh() {
  const run = async () => {
    try {
      setSession(await send<Session>('/auth/refresh', { method: 'POST' }))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) setSession(null)
      throw error
    }
  }
  refreshing ??= navigator.locks.request('refresh-session', run).finally(() => {
    refreshing = undefined
  })
  return refreshing
}

if (state.status === 'loading') {
  refresh().catch(() => {
    // Offline or overloaded: show the site signed out, but keep the hint for the next visit.
    if (state.status !== 'loading') return
    state = { status: 'out', user: null }
    listeners.forEach((listener) => listener())
  })
}

export const useSession = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )

async function authed<T>(path: string, options: Options = {}): Promise<T> {
  if (refreshing) await refreshing.catch(() => undefined)
  try {
    return await send<T>(path, options, accessToken)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || !accessToken) throw error
    await refresh()
    return send<T>(path, options, accessToken)
  }
}

const post = (body?: unknown): Options => ({ method: 'POST', body })

export const api = {
  async authenticate(mode: 'login' | 'register', email: string, password: string) {
    setSession(await send<Session>(`/auth/${mode}`, post({ email, password })))
  },
  async logout() {
    await send('/auth/logout', post()).catch(() => undefined)
    setSession(null)
    tabs.postMessage('logout')
  },
  forgotPassword: (email: string) => send<null>('/auth/forgot-password', post({ email })),
  resetPassword: (token: string, password: string) => send<null>('/auth/reset-password', post({ token, password })),

  films: () => send<Film[]>('/films', {}),
  cinemas: () => send<Cinema[]>('/cinemas', {}),
  listings: (date: string) => send<Listing[]>(`/showtimes?date=${date}`, {}),
  showtime: (id: string) => send<Showtime>(`/showtimes/${id}`, {}),
  availability: (id: string) => send<Availability>(`/showtimes/${id}/availability`, {}),

  myHold: (showtimeId: string) => authed<Hold | null>(`/showtimes/${showtimeId}/hold`),
  createHold: (showtimeId: string, seatIds: string[]) => authed<Hold>(`/showtimes/${showtimeId}/holds`, post({ seatIds })),
  releaseHold: (holdId: string) => authed<null>(`/holds/${holdId}`, { method: 'DELETE' }),

  /** A hold becomes at most one booking, so its id doubles as the idempotency key. */
  createBooking: (holdId: string) => authed<{ id: string }>('/bookings', { ...post({ holdId }), idempotencyKey: holdId }),
  bookings: () => authed<Booking[]>('/bookings'),
  booking: (id: string) => authed<Booking>(`/bookings/${id}`),
  pay: (id: string, method: PaymentMethod) =>
    authed<null>(`/bookings/${id}/pay`, { ...post({ method }), idempotencyKey: crypto.randomUUID() }),
  cancelBooking: (id: string) => authed<null>(`/bookings/${id}/cancel`, post()),

  sales: (date: string) => authed<SalesRow[]>(`/admin/sales?date=${date}`),
  screens: () => authed<{ id: string; name: string }[]>('/admin/screens'),
  addShowtime: (input: {
    filmId: string; screenId: string; localStart: string; format: string; standardCents: number; premiumCents: number
  }) => authed<{ id: string }>('/admin/showtimes', post(input)),
  removeShowtime: (id: string) => authed<null>(`/admin/showtimes/${id}`, { method: 'DELETE' }),
}
