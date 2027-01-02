import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { isCalm } from '../lib/hooks'

const within = (value: number) => Math.max(-1, Math.min(1, value))

/** Something held in the hand: it leans towards the pointer, or with the phone, and the light moves over it. */
export function Held({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)

  function lean(x: number, y: number) {
    box.current?.style.setProperty('--tx', within(x).toFixed(3))
    box.current?.style.setProperty('--ty', within(y).toFixed(3))
  }
  function follow({ clientX, clientY }: PointerEvent) {
    if (isCalm()) return
    const { left, top, width, height } = box.current!.getBoundingClientRect()
    lean(((clientX - left) / width) * 2 - 1, ((clientY - top) / height) * 2 - 1)
  }
  function release() {
    box.current?.style.removeProperty('--tx')
    box.current?.style.removeProperty('--ty')
  }

  useEffect(() => {
    if (isCalm()) return
    // However someone holds their phone at first counts as straight.
    let start: [number, number] | undefined
    const onTurn = ({ gamma, beta }: DeviceOrientationEvent) => {
      if (gamma === null || beta === null) return
      start ??= [gamma, beta]
      lean((gamma - start[0]) / 22, (beta - start[1]) / 22)
    }
    window.addEventListener('deviceorientation', onTurn)
    return () => window.removeEventListener('deviceorientation', onTurn)
  }, [])

  return <div ref={box} className="held" onPointerMove={follow} onPointerLeave={release}>{children}</div>
}
