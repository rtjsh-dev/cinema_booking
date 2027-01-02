import type { Seat } from './types'

/** Seats next to each other are two half-seat steps apart. A wider gap is an aisle. */
const STEP = 2

/** The free seats around `seat` that can be reached without crossing an aisle or a gap. */
function runAround(row: Map<number, Seat>, seat: Seat) {
  const run = [seat]
  for (let next = row.get(seat.x - STEP); next; next = row.get(next.x - STEP)) run.unshift(next)
  for (let next = row.get(seat.x + STEP); next; next = row.get(next.x + STEP)) run.push(next)
  return run
}

const rowOf = (free: Seat[], y: number) =>
  new Map(free.filter((seat) => seat.y === y).map((seat) => [seat.x, seat]))

/**
 * Up to `count` free neighbours including `seat`. They extend to the right of it, and shift
 * left only when there is no room, so it is easy to predict what a click will choose.
 */
export function blockFrom(free: Seat[], seat: Seat, count: number): Seat[] {
  const run = runAround(rowOf(free, seat.y), seat)
  const start = Math.max(0, Math.min(run.indexOf(seat), run.length - count))
  return run.slice(start, start + count)
}

/** The best `count` neighbours: central, about two thirds back. Standard seats before premium ones. */
export function bestBlock(all: Seat[], free: Seat[], count: number): Seat[] | null {
  const ideal = Math.max(...all.map((seat) => seat.y)) * 0.62
  // One row back is about as far as one seat sideways.
  const discomfort = (seat: Seat) => (seat.x / STEP) ** 2 + (seat.y - ideal) ** 2 * 1.5
  for (const category of ['standard', 'premium'] as const) {
    const candidates = free.filter((seat) => seat.category === category)
    let best: { seats: Seat[]; score: number } | null = null
    for (const seat of candidates) {
      const row = rowOf(candidates, seat.y)
      const seats = Array.from({ length: count }, (_, index) => row.get(seat.x + index * STEP)).filter((found) => found !== undefined)
      if (seats.length < count) continue
      const score = seats.reduce((sum, member) => sum + discomfort(member), 0)
      if (!best || score < best.score) best = { seats, score }
    }
    if (best) return best.seats
  }
  return null
}
