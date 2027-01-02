import { useEffect, useState, type ReactNode } from 'react'
import { messageOf, ApiError } from '../lib/api'
import { formatRuntime } from '../lib/format'
import { sourcesOf, tinyOf } from '../lib/pictures'
import type { Film } from '../lib/types'

export function Poster({ film, sizes, morph, eager }: { film: Film; sizes: string; morph?: boolean; eager?: boolean }) {
  return (
    <img
      className="poster"
      src={film.posterUrl}
      srcSet={sourcesOf(film.posterUrl, 400, 800, 342)}
      sizes={sizes}
      width={800}
      height={1200}
      alt={`Poster for ${film.title}`}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : 'auto'}
      style={{ viewTransitionName: morph ? 'poster' : undefined }}
    />
  )
}

/** The wide picture of a film, out of focus until all of it is there. Decorative: its title is always next to it. */
export function Still({ url, sizes, className, onLoad }: { url: string; sizes: string; className?: string; onLoad?: () => void }) {
  const [sharp, setSharp] = useState<string>()
  const srcSet = sourcesOf(url, 800, 1600, 780)
  useEffect(() => {
    let shown = true
    const full = new Image()
    // Ahead of the posters that another page may still be loading.
    Object.assign(full, { fetchPriority: 'high', sizes, srcset: srcSet, src: url })
    full.decode().then(() => shown && setSharp(url), () => undefined)
    return () => { shown = false }
  }, [url, sizes, srcSet])
  const source = sharp === url ? { sizes, srcSet, src: url } : { src: tinyOf(url), 'data-soft': true }
  return <img className={className} onLoad={onLoad} width={1600} height={680} alt="" fetchPriority="high" {...source} />
}

/** The light a picture throws around it. Too blurred to need more than the smallest version. */
export const Spill = ({ url }: { url: string }) => <img className="spill" src={tinyOf(url)} width={1600} height={680} alt="" fetchPriority="high" />

/** The curved outline of a cinema screen, for `clip-path: url(#screen-bend)`. */
export const ScreenShape = () => (
  <svg width="0" height="0" aria-hidden="true"><clipPath id="screen-bend" clipPathUnits="objectBoundingBox"><path d="M0 .3 Q.5 -.3 1 .3 L.965 1 Q.5 .55 .035 1 Z" /></clipPath></svg>
)

/** What a film is, in one line. */
export const Facts = ({ film }: { film: Film }) => (
  <p className="facts">
    <span className="certificate">{film.certificate}</span> {[formatRuntime(film.runtimeMin), film.genres.join(' and ').toLowerCase()].filter(Boolean).join(', ')}
  </p>
)

export const Notice = ({ children }: { children: ReactNode }) => <p className="notice" role="alert">{children}</p>

export const Loading = ({ what }: { what: string }) => (
  <p className="loading" role="status"><span className="reel" aria-hidden="true" />Loading {what}</p>
)

export function Failed({ error, retry }: { error: unknown; retry?: () => unknown }) {
  const missing = error instanceof ApiError && error.status === 404
  return (
    <div className="message">
      <p role="alert">{messageOf(error)}</p>
      {retry && !missing && <button className="button" onClick={() => void retry()}>Try again</button>}
    </div>
  )
}
