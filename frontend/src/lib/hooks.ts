import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router'
import { localDate } from './format'
import { queries } from './queries'
import type { Theme } from './types'

const root = document.documentElement
const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')

/** Lights the whole site in a film's colours. `dark` turns the house lights down. `seats` also clears the room of menus. */
export function useRoomLight(theme: Theme | undefined, mood?: 'dark' | 'seats') {
  const { bg, ink, accent } = theme ?? {}
  useLayoutEffect(() => {
    if (!bg || !ink || !accent) return
    root.style.setProperty('--film-bg', bg)
    root.style.setProperty('--film-ink', ink)
    root.style.setProperty('--film-accent', accent)
    themeColor?.setAttribute('content', mood ? '#120d18' : bg)
    return () => {
      for (const name of ['bg', 'ink', 'accent']) root.style.removeProperty(`--film-${name}`)
      themeColor?.setAttribute('content', '#efeaf6')
    }
  }, [bg, ink, accent, mood])
  // On its own, so that going from one film to the next never flashes the lights on.
  useLayoutEffect(() => {
    if (!mood) return
    root.classList.add('dim', mood)
    return () => root.classList.remove('dim', mood)
  }, [mood])
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} | TicketReel Cinemas`
  }, [title])
}

/** Something chosen on a page, kept in its address so that going back or sharing the link shows the same. */
export function useChoice(name: string) {
  const [params, setParams] = useSearchParams()
  const choose = (value: string, options?: { viewTransition: boolean }) =>
    setParams((current) => {
      current.set(name, value)
      return current
    }, { replace: true, preventScrollReset: true, ...options })
  return [params.get(name), choose] as const
}

/** How many days ahead people can look. */
export const DAYS = 7

/** The chosen day at the cinema: today, unless the address names another day we show. */
export function useDay(timezone: string) {
  const [asked, choose] = useChoice('date')
  const today = localDate(timezone)
  return [asked && asked > today && asked <= localDate(timezone, DAYS - 1) ? asked : today, choose] as const
}

const onConnection = (listener: () => void) => {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)
  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}
export const useOnline = () => useSyncExternalStore(onConnection, () => navigator.onLine)

/** Whether someone asked their device for less movement. */
export const isCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** For scrolling by script, which browsers do not calm down by themselves. */
export const scrollBehavior = (): ScrollBehavior => (isCalm() ? 'instant' : 'smooth')

/** Milliseconds until `expiresAt`, never below zero. */
export function useRemaining(expiresAt: string) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  return Math.max(0, Date.parse(expiresAt) - now)
}

/** Applies other people's holds and bookings to the seat map as they happen. */
export function useLiveSeats(showtimeId: string) {
  const client = useQueryClient()
  useEffect(() => {
    const { queryKey } = queries.availability(showtimeId)
    const source = new EventSource(`/api/v1/showtimes/${showtimeId}/live`)
    // Also runs after a reconnect, to catch up on what was missed.
    source.onopen = () => void client.invalidateQueries({ queryKey })
    source.onmessage = async (event: MessageEvent<string>) => {
      const { status, seatIds } = JSON.parse(event.data) as { status: 'free' | 'held' | 'taken'; seatIds: string[] }
      // A response already on its way may predate this change.
      await client.cancelQueries({ queryKey }, { silent: true })
      if (!client.getQueryData(queryKey)) return client.invalidateQueries({ queryKey })
      client.setQueryData(queryKey, (current) => {
        if (!current) return current
        const others = (ids: string[]) => ids.filter((id) => !seatIds.includes(id))
        return {
          taken: status === 'taken' ? [...others(current.taken), ...seatIds] : others(current.taken),
          held: status === 'held' ? [...others(current.held), ...seatIds] : others(current.held),
        }
      })
    }
    return () => source.close()
  }, [client, showtimeId])
}
