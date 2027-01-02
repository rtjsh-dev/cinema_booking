import { config } from '../../shared/config/config.js';
import { prisma } from '../../shared/db/prisma.js';
import { createShowtime, TURNAROUND_MINUTES } from './service.js';

const DAYS = 8;
const DAY = 24 * 60 * 60_000;
const FIRST_START = 11 * 60;
const LAST_START = 22 * 60;
const EVENING = 17 * 60;

const pad = (value: number) => String(value).padStart(2, '0');
const nextTen = (minute: number) => Math.ceil(minute / 10) * 10;

interface Options {
  /** Also plan around existing showings. Otherwise a day with any showing is left as people planned it. */
  fillGaps?: boolean;
  /** Mark this share of the seats as sold, so a demo looks alive. */
  soldShare?: (evening: boolean) => number;
}

interface Day {
  screenId: string;
  timezone: string;
  /** The date at the cinema: "2027-01-10" */
  date: string;
  format: string;
  films: { id: string; runtimeMin: number }[];
  /** Which film to begin with, and how many minutes after opening, so that screens differ. */
  offset: number;
  delay: number;
}

/** Plans one screen for one day. Returns how many showings it added. */
export const planDay = (day: Day, { fillGaps = false, soldShare }: Options = {}) =>
  prisma.$transaction(async (tx) => {
    const { screenId, timezone, date, format, films } = day;
    // In minutes since midnight at the cinema. Early showings of the next day can be in the way too.
    const busy = await tx.$queryRaw<{ from: number; to: number }[]>`
      SELECT (extract(epoch FROM (starts_at AT TIME ZONE ${timezone}) - ${date}::timestamp) / 60)::int AS "from",
             (extract(epoch FROM (free_at AT TIME ZONE ${timezone}) - ${date}::timestamp) / 60)::int AS "to"
      FROM showtimes
      WHERE screen_id = ${screenId}::uuid
        AND free_at > ${date}::timestamp AT TIME ZONE ${timezone}
        AND starts_at < (${date}::timestamp + interval '36 hours') AT TIME ZONE ${timezone}
      ORDER BY starts_at`;
    if (!fillGaps && busy.some(({ from }) => from >= 0 && from < 24 * 60)) return 0;

    let count = 0;
    for (let minute = FIRST_START + day.delay; minute <= LAST_START;) {
      const film = films[(day.offset + count) % films.length]!;
      const end = minute + film.runtimeMin + TURNAROUND_MINUTES;
      const obstacle = busy.find(({ from, to }) => from < end && to > minute);
      if (obstacle) {
        minute = nextTen(obstacle.to);
        continue;
      }
      const evening = minute >= EVENING;
      const id = await createShowtime(tx, {
        filmId: film.id,
        screenId,
        localStart: `${date}T${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`,
        format,
        standardCents: evening ? 1200 : 900,
        premiumCents: evening ? 1800 : 1400,
      });
      if (soldShare) {
        await tx.$executeRaw`
          UPDATE showtime_seats SET status = 'sold' WHERE showtime_id = ${id}::uuid AND random() < ${soldShare(evening)}::float8`;
      }
      count++;
      minute = nextTen(end);
    }
    return count;
  }, { timeout: 30_000 });

interface FillOptions {
  fillGaps?: boolean;
  demoSales?: boolean;
  /** Projection of each screen, by its id. Without it a screen keeps what it showed last. */
  formats?: Map<string, string>;
}

/** Plans showings of the listed films in every screen for the coming days. Returns how many it added. */
export async function fillSchedule({ fillGaps = false, demoSales = false, formats }: FillOptions = {}) {
  const films = await prisma.film.findMany({
    // Once real films arrive, the demo films get no new showings.
    where: { listed: true, releaseDate: { lte: new Date() }, ...(config.TMDB_TOKEN && { tmdbId: { not: null } }) },
    orderBy: { slug: 'asc' },
    select: { id: true, runtimeMin: true },
  });
  if (films.length === 0) return 0;
  const screens = await prisma.screen.findMany({
    include: { cinema: true, showtimes: { orderBy: { startsAt: 'desc' }, take: 1, select: { format: true } } },
    orderBy: { id: 'asc' },
  });

  let created = 0;
  for (const [index, { id: screenId, cinema: { timezone }, showtimes }] of screens.entries()) {
    const format = formats?.get(screenId) ?? showtimes[0]?.format ?? '2D';
    for (let day = 0; day < DAYS; day++) {
      const date = new Date(Date.now() + day * DAY).toLocaleDateString('en-CA', { timeZone: timezone });
      // Busier in the evening, and sooner rather than later.
      const soldShare = (evening: boolean) => Math.max(0.05, (evening ? 0.6 : 0.3) - day * 0.06);
      created += await planDay(
        { screenId, timezone, date, format, films, offset: index * 2 + day, delay: (index % 4) * 20 },
        { fillGaps, ...(demoSales && { soldShare }) },
      );
    }
  }
  return created;
}
