import { useEffect, type CSSProperties } from 'react'
import { formatRemaining } from '../lib/format'
import { useRemaining } from '../lib/hooks'

interface Props { expiresAt: string; totalMinutes: number; label: string; onEnd: () => void }

export function Countdown({ expiresAt, totalMinutes, label, onEnd }: Props) {
  const remaining = useRemaining(expiresAt)
  const ended = remaining === 0
  useEffect(() => {
    if (ended) onEnd()
  }, [ended, onEnd])
  const style = { '--left': remaining / (totalMinutes * 60_000) } as CSSProperties
  return (
    <p className={remaining < 60_000 ? 'countdown urgent' : 'countdown'} style={style}>
      <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" /><circle cx="20" cy="20" r="17" pathLength={1} /></svg>
      <span><strong role="timer">{formatRemaining(remaining)}</strong> {label}</span>
    </p>
  )
}
