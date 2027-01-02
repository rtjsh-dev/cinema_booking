import { cachedJson } from '../../shared/cache/cache.js';
import { prisma, type Tx } from '../../shared/db/prisma.js';
import { notFound } from '../../shared/errors/errors.js';
import { heldSeats } from '../holds/service.js';

export const PLAN_TTL = 300;
/** Trailers before the film and cleaning after it. */
export const TURNAROUND_MINUTES = 30;

/** Everything about a showtime that does not change while seats are being sold. */
export const showtime = (id: string) =>
  cachedJson(`showtime:${id}`, PLAN_TTL, async () => {
    const found = await prisma.showtime.findUnique({
      where: { id },
      include: {
        screen: { include: { cinema: true } },
        seats: { include: { seat: true }, orderBy: [{ seat: { y: 'asc' } }, { seat: { x: 'asc' } }] },
      },
    });
    if (!found) throw notFound('showtime');
    return {
      id: found.id,
      filmId: found.filmId,
      startsAt: found.startsAt.toISOString(),
      format: found.format,
      screen: found.screen.name,
      cinema: found.screen.cinema,
      seats: found.seats.map(({ id: seatId, priceCents, seat }) => ({
        id: seatId, row: seat.rowLabel, number: seat.seatNumber, x: seat.x, y: seat.y, category: seat.category, priceCents,
      })),
    };
  });

export async function availability(id: string) {
  const [taken, held] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM showtime_seats WHERE showtime_id = ${id}::uuid AND status <> 'available'`,
    heldSeats(id),
  ]);
  return { taken: taken.map((seat) => seat.id), held };
}

export interface NewShowtime {
  filmId: string;
  screenId: string;
  /** Wall-clock time at the cinema: "2027-01-10T19:30" */
  localStart: string;
  format: string;
  standardCents: number;
  premiumCents: number;
}

/** Creates a showtime together with its seat inventory. Returns null if the film or screen is unknown. */
export async function createShowtime(tx: Tx, input: NewShowtime) {
  const [created] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO showtimes (id, film_id, screen_id, starts_at, free_at, format)
    SELECT gen_random_uuid(), f.id, sc.id, start.at,
           start.at + make_interval(mins => f.runtime_min + ${TURNAROUND_MINUTES}::int), ${input.format}
    FROM films f, screens sc
    JOIN cinemas c ON c.id = sc.cinema_id
    CROSS JOIN LATERAL (SELECT ${input.localStart}::timestamp AT TIME ZONE c.timezone AS at) start
    WHERE f.id = ${input.filmId}::uuid AND sc.id = ${input.screenId}::uuid
    RETURNING id`;
  if (!created) return null;
  await tx.$executeRaw`
    INSERT INTO showtime_seats (id, showtime_id, seat_id, price_cents)
    SELECT gen_random_uuid(), ${created.id}::uuid, id,
           CASE category WHEN 'premium' THEN ${input.premiumCents}::int ELSE ${input.standardCents}::int END
    FROM seats WHERE screen_id = ${input.screenId}::uuid`;
  return created.id;
}
