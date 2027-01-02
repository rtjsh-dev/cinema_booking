import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { startBeam, type Beam } from '../lib/beam'
import { hasOpened } from '../lib/format'
import { isCalm, useRoomLight } from '../lib/hooks'
import { queries } from '../lib/queries'
import { Still } from './Bits'
import { Icon } from './Icon'

const SECONDS_PER_FILM = 7

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
const HOLES = [0, 1, 2, 3, 4].map((i) => (i * 2 * Math.PI) / 5)
const SPOOL = [circle(0, 0, 50), circle(0, 0, 5), ...HOLES.map((turn) => circle(30 * Math.sin(turn), -30 * Math.cos(turn), 12.5))].join('')
const Spool = ({ side }: { side: 'left' | 'right' }) => (
  <svg className={`spool ${side}`} viewBox="-50 -50 100 100" aria-hidden="true"><path d={SPOOL} fill="currentColor" fillRule="evenodd" /></svg>
)

const pictureOf = (url: string) => (window.innerWidth < 900 ? url.replace('/w1280/', '/w780/').replace(/(?<!-800)\.webp$/, '-800.webp') : url)

/** The logo, alive: the form is the projector, and its light shows every film that is on. `busy` makes the lamp work harder. */
export function Projector({ busy = false, children }: { busy?: boolean; children: ReactNode }) {
  const { data: films } = useQuery(queries.films)
  const showing = films?.filter(({ listed, releaseDate }) => listed && hasOpened(releaseDate)) ?? []
  const [turn, setTurn] = useState(0)
  const [paused, setPaused] = useState(isCalm)
  const [typing, setTyping] = useState(false)
  const [works, setWorks] = useState(true)
  const film = showing[turn % showing.length]
  const following = showing[(turn + 1) % showing.length]
  const canvas = useRef<HTMLCanvasElement>(null)
  const lens = useRef<HTMLSpanElement>(null)
  const beam = useRef<Beam>(undefined)
  useRoomLight(film?.theme, 'dark')

  useEffect(() => {
    const [area, glass] = [canvas.current!, lens.current!]
    const started = startBeam(area, () => {
      const [room, spot] = [area.getBoundingClientRect(), glass.getBoundingClientRect()]
      const upright = spot.width > spot.height
      return {
        upright,
        x: (upright ? (spot.left + spot.right) / 2 : spot.right) - room.left,
        y: (upright ? spot.top : (spot.top + spot.bottom) / 2) - room.top,
        // Beside the menu on a wide screen the light stops below it.
        top: upright ? 0 : (document.querySelector('.site-header')?.clientHeight ?? 0),
      }
    }, isCalm())
    beam.current = started
    // oxlint-disable-next-line react-hooks/set-state-in-effect -- only the browser can say whether it draws the light
    if (!started) setWorks(false)
    const onMove = ({ clientX, clientY }: PointerEvent) => {
      if (started) started.pointer = [clientX, clientY + window.scrollY]
    }
    window.addEventListener('pointermove', onMove)
    return () => {
      window.removeEventListener('pointermove', onMove)
      started?.stop()
    }
  }, [])

  const still = film?.stillUrl
  useEffect(() => {
    if (!still) return
    const image = new Image()
    let current = true
    image.src = pictureOf(still)
    image.decode().then(() => current && beam.current?.show(image), () => undefined)
    return () => {
      current = false
    }
  }, [still])

  // Nobody wants the light to change while they type.
  const running = !paused && !typing && !busy && showing.length > 1
  useEffect(() => {
    if (!running) return
    const timer = setTimeout(() => setTurn((now) => now + 1), SECONDS_PER_FILM * 1000)
    if (following) new Image().src = pictureOf(following.stillUrl)
    return () => clearTimeout(timer)
  }, [running, turn, following])
  useEffect(() => {
    if (!beam.current) return
    beam.current.glow = busy ? 1 : 0
    if (busy) beam.current.aperture = 1
  }, [busy])

  /** The projector looks away while a password is being typed, unless it is shown anyway. */
  function look(target: EventTarget | null) {
    const field = target instanceof HTMLInputElement ? target : null
    setTyping(field !== null)
    if (beam.current) beam.current.aperture = field?.type === 'password' ? 0.3 : 1
  }

  return (
    <div className="projector" data-busy={busy || undefined}>
      {works ? <canvas ref={canvas} className="projector-light" aria-hidden="true" /> : film && <Still className="projector-light plain" url={film.stillUrl} sizes="100vw" />}
      <div className="projector-body" onFocus={(event) => look(event.target)} onBlur={(event) => look(event.relatedTarget)}>
        <Spool side="left" /><Spool side="right" />
        <span ref={lens} className="projector-lens" aria-hidden="true" />
        <div>{children}</div>
      </div>
      {film && (
        <div className="projector-film">
          <button aria-label={paused ? 'Play the films' : 'Pause the films'} onClick={() => setPaused(!paused)}><Icon name={paused ? 'play' : 'pause'} /></button>
          <p>Now showing<br /><Link to={`/films/${film.slug}`} viewTransition>{film.title}</Link></p>
        </div>
      )}
    </div>
  )
}
