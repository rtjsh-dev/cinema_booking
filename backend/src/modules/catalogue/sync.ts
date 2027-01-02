import type { FastifyBaseLogger } from 'fastify';
import { config } from '../../shared/config/config.js';
import { prisma } from '../../shared/db/prisma.js';
import { redis } from '../../shared/redis/redis.js';
import { fillSchedule } from '../showtimes/schedule.js';
import { themeOf } from './theme.js';
import { readFilm, readPoster, readProgramme, type TmdbFilm } from './tmdb.js';

const REFRESH_SECONDS = 60 * 60;
const RETRY_SECONDS = 5 * 60;
/** TMDB allows keeping its data for six months. Older films that tickets still mention are read again before that. */
const STALE_MS = 150 * 24 * 60 * 60_000;

async function save({ slug, ...film }: TmdbFilm) {
  const known = await prisma.film.findUnique({ where: { tmdbId: film.tmdbId }, select: { posterUrl: true } });
  const details = {
    ...film,
    syncedAt: new Date(),
    ...(known?.posterUrl !== film.posterUrl && { theme: await themeOf(await readPoster(film.posterUrl)) }),
  };
  // The slug stays as it was, so links keep working if a title changes.
  if (known) await prisma.film.update({ where: { tmdbId: film.tmdbId }, data: details });
  // After a first deployment the seed and the worker add the same films at the same time.
  else await prisma.film.createMany({ data: { theme: {}, ...details, slug }, skipDuplicates: true });
}

/**
 * Brings the films up to date with TMDB. If anything goes wrong, the site keeps the films it has.
 * `replaceDemo` also removes coming showings of the demo films, except those that someone booked.
 */
export async function syncFilms({ replaceDemo = false } = {}) {
  const films = await readProgramme();
  if (films.length === 0) throw new Error(`TMDB lists no films for region ${config.TMDB_REGION}`);
  for (const film of films) await save(film);

  const stale = await prisma.film.findMany({ where: { tmdbId: { not: null }, syncedAt: { lt: new Date(Date.now() - STALE_MS) } }, take: 20 });
  for (const { tmdbId, releaseDate } of stale) {
    const film = await readFilm(tmdbId!, releaseDate);
    if (film) await save(film);
  }

  const removed = replaceDemo
    ? await prisma.$executeRaw`
      DELETE FROM showtimes s USING films f
      WHERE f.id = s.film_id AND f.tmdb_id IS NULL AND s.starts_at > now()
        AND NOT EXISTS (SELECT FROM bookings b WHERE b.showtime_id = s.id)`
    : 0;
  // A film that has left the list stays until its last planned showing.
  await prisma.$executeRaw`
    UPDATE films f SET listed = (
      coalesce(f.tmdb_id = ANY(${films.map((film) => film.tmdbId)}::int[]), false)
      OR EXISTS (SELECT FROM showtimes s WHERE s.film_id = f.id AND s.starts_at > now()))`;
  await prisma.$executeRaw`
    DELETE FROM films f WHERE NOT f.listed AND f.tmdb_id IS NOT NULL
      AND NOT EXISTS (SELECT FROM showtimes s WHERE s.film_id = f.id)`;
  return { films: films.length, removed };
}

/** Hourly at most, however many workers there are and however often they restart. */
export async function refreshProgramme(log: FastifyBaseLogger) {
  const key = 'programme:fresh';
  if (!await redis.set(key, '1', 'EX', REFRESH_SECONDS, 'NX')) return;
  try {
    if (config.TMDB_TOKEN) log.info(await syncFilms(), 'films updated from TMDB');
    if (config.AUTO_SCHEDULE) log.info({ showtimes: await fillSchedule() }, 'schedule filled');
  } catch (error) {
    await redis.expire(key, RETRY_SECONDS).catch(() => undefined);
    throw error;
  }
}
