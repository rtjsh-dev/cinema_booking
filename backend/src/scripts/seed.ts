// Fills the database with films, cinemas and showtimes. The films are real ones if TMDB_TOKEN is set.
// Safe to run again: it keeps what exists and tops the schedule up for the next days.
import { syncFilms } from '../modules/catalogue/sync.js';
import { fillSchedule } from '../modules/showtimes/schedule.js';
import { config } from '../shared/config/config.js';
import { prisma } from '../shared/db/prisma.js';
import { redis, redisStarted } from '../shared/redis/redis.js';
import { CINEMAS, FILMS, seatsOf } from './seed-data.js';

const DAY = 24 * 60 * 60_000;
const timezone = process.env.SEED_TIMEZONE ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

let removed = 0;
let source = `${FILMS.length} demo films`;
if (config.TMDB_TOKEN) {
  const synced = await syncFilms({ replaceDemo: true });
  removed = synced.removed;
  source = `${synced.films} films from TMDB`;
} else {
  for (const { releaseInDays, ...film } of FILMS) {
    await prisma.film.upsert({
      where: { slug: film.slug },
      create: { ...film, releaseDate: new Date(Date.now() + releaseInDays * DAY) },
      update: { ...film, listed: true },
    });
  }
}
for (const { screens, ...cinema } of CINEMAS) {
  const { id: cinemaId } = await prisma.cinema.upsert({ where: { slug: cinema.slug }, create: { ...cinema, timezone }, update: {} });
  for (const plan of screens) {
    const exists = await prisma.screen.findUnique({ where: { cinemaId_name: { cinemaId, name: plan.name } } });
    if (!exists) await prisma.screen.create({ data: { cinemaId, name: plan.name, seats: { createMany: { data: seatsOf(plan) } } } });
  }
}

const screens = await prisma.screen.findMany({ include: { cinema: true } });
const planned = new Map(CINEMAS.flatMap((c) => c.screens.map((s) => [`${c.slug}/${s.name}`, s.format] as const)));
const formats = new Map(screens.map((s) => [s.id, planned.get(`${s.cinema.slug}/${s.name}`) ?? '2D'] as const));
const created = await fillSchedule({ demoSales: true, formats, fillGaps: removed > 0 });

await redisStarted();
const cached = await redis.keys('cache:*');
if (cached.length > 0) await redis.del(...cached);
console.log(`Seeded ${source}, ${CINEMAS.length} cinemas and ${created} new showtimes (${timezone}).`);
await prisma.$disconnect();
redis.disconnect();
