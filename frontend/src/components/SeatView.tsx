import type { CSSProperties } from 'react'
import { seatLabel } from '../lib/format'
import { Still } from './Bits'
import type { Seat } from '../lib/types'

// A simple model of the room, in half-seat steps: how far the first row is from the screen,
// how deep each row is, and how much each row rises.
const FIRST_ROW = 32
const ROW_DEPTH = 2.6
const ROW_RISE = 0.75
const SCREEN_CENTRE = 5.5

/** What the film looks like from a seat. Moves like a camera when the seat changes. */
export function SeatView({ seat, stillUrl }: { seat: Seat | undefined; stillUrl: string | undefined }) {
  const x = seat?.x ?? 0
  const y = seat?.y ?? 5
  const distance = FIRST_ROW + y * ROW_DEPTH
  const style = {
    '--side': -x,
    '--up': -(SCREEN_CENTRE - y * ROW_RISE),
    '--distance': distance,
    // Turning the head towards the middle of the screen.
    '--turn': `${(-Math.atan2(x, distance) * 180) / Math.PI}deg`,
  } as CSSProperties
  return (
    <figure className="view" style={style}>
      <div className="view-room" aria-hidden="true">
        {stillUrl && <Still url={stillUrl} sizes="20rem" />}
        <div className="view-heads" data-front={y < 1 || undefined} />
      </div>
      <figcaption>{seat ? <>The view from <strong>{seatLabel(seat)}</strong></> : 'The view from the middle'}</figcaption>
    </figure>
  )
}
