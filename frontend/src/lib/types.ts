export interface User { id: string; email: string; role: 'customer' | 'admin' }

export interface Theme { bg: string; ink: string; accent: string }

export interface Film {
  id: string; slug: string; title: string; tagline: string; synopsis: string; director: string
  cast: string[]; genres: string[]; certificate: string; runtimeMin: number; releaseDate: string
  posterUrl: string; stillUrl: string; theme: Theme
  /** Shown on the site. The others are only there for tickets that mention them. */
  listed: boolean
}

export interface Cinema { id: string; slug: string; name: string; city: string; address: string; timezone: string }

export interface Listing {
  id: string; filmId: string; cinemaId: string; screen: string; format: string; startsAt: string
  fromCents: number; seatsTotal: number; seatsLeft: number
}

export interface Seat {
  id: string; row: string; number: number; category: 'standard' | 'premium'; priceCents: number
  /** Position in half-seat steps, centred on zero */
  x: number
  y: number
}

export interface Showtime {
  id: string; filmId: string; startsAt: string; format: string; screen: string; cinema: Cinema; seats: Seat[]
}

export interface Availability { taken: string[]; held: string[] }

export interface Hold { holdId: string; seatIds: string[]; expiresAt: string }

export interface Booking {
  id: string; code: string; status: 'pending' | 'confirmed' | 'expired' | 'cancelled'
  totalCents: number; expiresAt: string; createdAt: string; cancellable: boolean
  showtime: {
    id: string; startsAt: string; format: string; screen: string
    cinema: { name: string; address: string; city: string; timezone: string }
  }
  film: { slug: string; title: string; certificate: string; runtimeMin: number }
  seats: { label: string; category: Seat['category']; priceCents: number }[]
  payment: 'processing' | 'succeeded' | 'failed' | 'refund_pending' | 'refunded' | null
}

export type PaymentMethod = 'test_approve' | 'test_decline'

export interface SalesRow {
  id: string; startsAt: string; film: string; cinema: string; screen: string; timezone: string; format: string
  seatsTotal: number; seatsSold: number; seatsReserved: number; revenueCents: number
}
