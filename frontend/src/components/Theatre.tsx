import { useState, type ReactNode } from 'react'
import { useRoomLight } from '../lib/hooks'
import type { Film } from '../lib/types'
import { ScreenShape, Spill, Still } from './Bits'

/** The lights are down and the film is on the screen. What you hold is in front of it. */
export function Theatre({ film, above, children }: { film: Film | undefined; above: ReactNode; children: ReactNode }) {
  useRoomLight(film?.theme, 'dark')
  // The picture starts out of focus, as soon as there is anything to show.
  const [ready, setReady] = useState<string>()
  return (
    <div className="theatre">
      {above}
      <div className="big-screen" key={film?.id} data-ready={(film && ready === film.id) || undefined}>
        <ScreenShape />
        {film && <><Still url={film.stillUrl} sizes="(min-width: 56rem) 70rem, 100vw" onLoad={() => setReady(film.id)} /><Spill url={film.stillUrl} /></>}
      </div>
      {children}
    </div>
  )
}
