import type { z } from 'zod';
import { cachedJson } from '../../shared/cache/cache.js';
import { prisma } from '../../shared/db/prisma.js';
import type { FilmSchema, ListingSchema } from './schema.js';

export const FILMS_TTL = 60;
export const LISTINGS_TTL = 5;

export const films = () =>
  cachedJson('films', FILMS_TTL, async () => {
    const rows = await prisma.film.findMany({ orderBy: [{ releaseDate: 'desc' }, { title: 'asc' }] });
    return rows.map(({ tmdbId: _tmdbId, syncedAt: _syncedAt, ...film }): z.infer<typeof FilmSchema> => ({
      ...film,
      releaseDate: film.releaseDate.toISOString().slice(0, 10),
      theme: film.theme as z.infer<typeof FilmSchema>['theme'],
    }));
  });

export const cinemas = () => cachedJson('cinemas', FILMS_TTL, () => prisma.cinema.findMany({ orderBy: { name: 'asc' } }));

/** Everything still to come on one calendar day, in each cinema's own time zone. */
export const listings = (date: string) =>
  cachedJson(`listings:${date}`, LISTINGS_TTL, async () => {
    const rows = await prisma.$queryRaw<(Omit<z.infer<typeof ListingSchema>, 'startsAt'> & { startsAt: Date })[]>`
      SELECT s.id, s.film_id AS "filmId", sc.cinema_id AS "cinemaId", sc.name AS screen, s.format,
             s.starts_at AS "startsAt", p."fromCents", p."seatsTotal", a."seatsLeft"
      FROM showtimes s
      JOIN screens sc ON sc.id = s.screen_id
      JOIN cinemas c ON c.id = sc.cinema_id
      CROSS JOIN LATERAL (
        SELECT min(price_cents) AS "fromCents", count(*)::int AS "seatsTotal"
        FROM showtime_seats WHERE showtime_id = s.id) p
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS "seatsLeft"
        FROM showtime_seats WHERE showtime_id = s.id AND status = 'available') a
      WHERE s.starts_at > now()
        AND s.starts_at >= (${date}::date)::timestamp AT TIME ZONE c.timezone
        AND s.starts_at < (${date}::date + 1)::timestamp AT TIME ZONE c.timezone
      ORDER BY s.starts_at, sc.name`;
    return rows.map((row) => ({ ...row, startsAt: row.startsAt.toISOString() }));
  });
