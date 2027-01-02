import { prisma } from '../../shared/db/prisma.js';
import { conflict, notFound } from '../../shared/errors/errors.js';
import { createShowtime, type NewShowtime } from '../showtimes/service.js';

export async function sales(date: string) {
  const rows = await prisma.$queryRaw<{
    id: string; startsAt: Date; film: string; cinema: string; screen: string; timezone: string; format: string;
    seatsTotal: number; seatsSold: number; seatsReserved: number; revenueCents: number;
  }[]>`
    SELECT s.id, s.starts_at AS "startsAt", f.title AS film, c.name AS cinema, sc.name AS screen, c.timezone, s.format,
           count(*)::int AS "seatsTotal",
           (count(*) FILTER (WHERE ss.status = 'sold'))::int AS "seatsSold",
           (count(*) FILTER (WHERE ss.status = 'reserved'))::int AS "seatsReserved",
           (coalesce(sum(ss.price_cents) FILTER (WHERE ss.status = 'sold'), 0))::int AS "revenueCents"
    FROM showtimes s
    JOIN films f ON f.id = s.film_id
    JOIN screens sc ON sc.id = s.screen_id
    JOIN cinemas c ON c.id = sc.cinema_id
    JOIN showtime_seats ss ON ss.showtime_id = s.id
    WHERE s.starts_at >= (${date}::date)::timestamp AT TIME ZONE c.timezone
      AND s.starts_at < (${date}::date + 1)::timestamp AT TIME ZONE c.timezone
    GROUP BY s.id, f.id, sc.id, c.id
    ORDER BY c.name, sc.name, s.starts_at`;
  return rows.map((row) => ({ ...row, startsAt: row.startsAt.toISOString() }));
}

export const screens = async () =>
  (await prisma.screen.findMany({ include: { cinema: true }, orderBy: [{ cinema: { name: 'asc' } }, { name: 'asc' }] }))
    .map((screen) => ({ id: screen.id, name: `${screen.cinema.name}, ${screen.name}` }));

export async function addShowtime(input: NewShowtime) {
  try {
    const id = await prisma.$transaction((tx) => createShowtime(tx, input));
    if (!id) throw notFound('film or screen');
    return { id };
  } catch (error) {
    if (String(error).includes('screen_not_double_booked')) {
      throw conflict('SCREEN_BUSY', 'Another film is showing on this screen at that time.');
    }
    throw error;
  }
}

export async function removeShowtime(id: string) {
  await prisma.$transaction(async (tx) => {
    // Blocks new bookings, which need a share lock on this row, until we are done.
    const [showtime] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM showtimes WHERE id = ${id}::uuid FOR UPDATE`;
    if (!showtime) throw notFound('showtime');
    if (await tx.booking.count({ where: { showtimeId: id } })) {
      throw conflict('HAS_BOOKINGS', 'People have booked this showing, so it cannot be removed.');
    }
    await tx.showtime.delete({ where: { id } });
  });
}
