import { useQueryClient } from '@tanstack/react-query'
import type { CSSProperties } from 'react'
import { Link } from 'react-router'
import { formatCents, formatTime } from '../lib/format'
import { queries } from '../lib/queries'
import type { Listing } from '../lib/types'

/** Start times as links to the seat map. The bar shows how full the screen is. */
export function Times({ listings, timezone }: { listings: Listing[]; timezone: string }) {
  const client = useQueryClient()
  return (
    <ul className="times">
      {listings.map((listing) => {
        const time = formatTime(listing.startsAt, timezone)
        const left = listing.seatsLeft
        if (left === 0) {
          return <li key={listing.id} className="time full"><strong>{time}</strong><span>Sold out</span></li>
        }
        const prefetch = () => void client.prefetchQuery(queries.showtime(listing.id))
        const style = { '--sold': 1 - left / listing.seatsTotal } as CSSProperties
        return (
          <li key={listing.id}>
            <Link className="time" to={`/showtimes/${listing.id}`} viewTransition style={style} onPointerEnter={prefetch} onFocus={prefetch}>
              <strong>{time}</strong>
              <span>{left <= 15 ? `${left} left` : `${listing.format}, ${formatCents(listing.fromCents)}`}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
