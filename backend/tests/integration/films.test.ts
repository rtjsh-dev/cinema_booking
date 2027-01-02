import { randomInt } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { syncFilms } from '../../src/modules/catalogue/sync.js';
import { themeFromPixels } from '../../src/modules/catalogue/theme.js';
import { planDay } from '../../src/modules/showtimes/schedule.js';
import { config } from '../../src/shared/config/config.js';
import { prisma } from '../../src/shared/db/prisma.js';
import { hold, book, newShowtime, newUser } from './helpers.js';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const poster = await sharp({ create: { width: 20, height: 30, channels: 3, background: '#b3121d' } }).jpeg().toBuffer();

const movie = (id: number, changes: object = {}) => ({
  id, title: 'Amélie & the Sea', tagline: '', overview: 'A story.', runtime: 101, release_date: inDays(-3),
  poster_path: '/p.jpg', backdrop_path: '/b.jpg', genres: [{ name: 'Drama' }, { name: 'War' }, { name: 'Music' }],
  credits: { cast: [{ name: 'A' }, { name: 'B' }], crew: [{ name: 'C', job: 'Writer' }, { name: 'D', job: 'Director' }] },
  release_dates: { results: [
    { iso_3166_1: 'US', release_dates: [{ certification: '', type: 1 }, { certification: 'PG-13', type: 3 }] },
    { iso_3166_1: 'GB', release_dates: [{ certification: '12A', type: 3 }] },
  ] },
  ...changes,
});

let showing: ReturnType<typeof movie>[];
let soon: ReturnType<typeof movie>[];
let calls: string[];

beforeEach(() => {
  config.TMDB_TOKEN = 'test-token';
  config.TMDB_REGION = 'US';
  [showing, soon, calls] = [[], [], []];
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input);
    calls.push(url.pathname);
    if (url.hostname === 'image.tmdb.org') return new Response(new Uint8Array(poster));
    if (url.pathname.endsWith('/now_playing')) return Response.json({ results: showing });
    if (url.pathname.endsWith('/upcoming')) return Response.json({ results: soon });
    const found = [...showing, ...soon].find(({ id }) => url.pathname.endsWith(`/movie/${id}`));
    return found ? Response.json(found) : Response.json({}, { status: 404 });
  });
});
afterEach(() => {
  config.TMDB_TOKEN = '';
  vi.unstubAllGlobals();
});

const newId = () => randomInt(1, 2 ** 31);
const filmOf = (tmdbId: number) => prisma.film.findUnique({ where: { tmdbId } });

test('films from TMDB become our films, with the rating of our region', async () => {
  const [now, next, unfinished] = [newId(), newId(), newId()];
  showing = [movie(now), movie(unfinished, { runtime: 0 })];
  soon = [movie(now), movie(next, { release_date: inDays(9) })];
  config.TMDB_REGION = 'GB';
  await syncFilms();

  expect(await filmOf(now)).toMatchObject({
    slug: `amelie-the-sea-${now}`, title: 'Amélie & the Sea', director: 'D', cast: ['A', 'B'], genres: ['Drama', 'War'],
    certificate: '12A', runtimeMin: 101, posterUrl: '/tmdb/w780/p.jpg', stillUrl: '/tmdb/w1280/b.jpg', listed: true,
    theme: { bg: expect.stringMatching(/^#[0-9a-f]{6}$/) },
  });
  expect((await filmOf(next))?.releaseDate.toISOString().slice(0, 10)).toBe(inDays(9));
  expect(await filmOf(unfinished)).toBeNull();
});

test('both kinds of TMDB key are sent the way TMDB expects', async () => {
  const sent: { key: string | null; header: string | undefined }[] = [];
  const answer = fetch;
  vi.stubGlobal('fetch', async (input: string, init?: { headers?: Record<string, string> }) => {
    const url = new URL(input);
    if (url.hostname === 'api.themoviedb.org') sent.push({ key: url.searchParams.get('api_key'), header: init?.headers?.authorization });
    return answer(input);
  });
  showing = [movie(newId())];
  for (const [key, expected] of [
    ['0123456789abcdef0123456789abcdef', { key: '0123456789abcdef0123456789abcdef', header: undefined }],
    ['long.read.token', { key: null, header: 'Bearer long.read.token' }],
  ] as const) {
    config.TMDB_TOKEN = key;
    sent.length = 0;
    await syncFilms();
    expect(sent.length).toBeGreaterThan(0);
    for (const request of sent) expect(request).toEqual(expected);
  }
});

test('a TMDB request that fails is tried again five times before success', async () => {
  const id = newId();
  const answer = fetch;
  let attempts = 0;
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/now_playing') && ++attempts <= 5) return new Response('', { status: 503 });
    return answer(input);
  });
  showing = [movie(id)];
  await syncFilms();
  expect(attempts).toBe(6);
  expect(await filmOf(id)).not.toBeNull();
});

test('the seed and the worker can sync at the same moment', async () => {
  const ids = [newId(), newId(), newId()];
  showing = ids.map((id) => movie(id));
  await Promise.all([syncFilms(), syncFilms(), syncFilms()]);
  expect(await prisma.film.count({ where: { tmdbId: { in: ids }, listed: true } })).toBe(3);
});

test('syncing again updates a film, keeps its address and does not read an unchanged poster', async () => {
  const id = newId();
  showing = [movie(id)];
  await syncFilms();
  const before = await filmOf(id);
  showing = [movie(id, { title: 'New name', release_dates: { results: [] } })];
  calls = [];
  await syncFilms();
  expect(await filmOf(id)).toMatchObject({ id: before!.id, slug: before!.slug, title: 'New name', certificate: 'NR', theme: before!.theme });
  expect(calls.some((path) => path.endsWith('.jpg'))).toBe(false);
});

test('a film that leaves cinemas stays for its showings, and trouble at TMDB changes nothing', async () => {
  const [stays, unplanned] = [newId(), newId()];
  showing = [movie(stays), movie(unplanned)];
  await syncFilms();
  const { id: showtimeId } = await newShowtime(1);
  await prisma.showtime.update({ where: { id: showtimeId }, data: { filmId: (await filmOf(stays))!.id } });

  showing = [];
  await expect(syncFilms()).rejects.toThrow('no films');
  expect(await filmOf(unplanned)).toMatchObject({ listed: true });

  showing = [movie(newId())];
  await syncFilms();
  expect(await filmOf(stays)).toMatchObject({ listed: true });
  expect(await filmOf(unplanned)).toBeNull();

  await prisma.showtime.update({ where: { id: showtimeId }, data: { startsAt: new Date(Date.now() - 1000) } });
  await syncFilms();
  expect(await filmOf(stays)).toMatchObject({ listed: false });
});

test('real films replace demo showings, except the ones people booked', async () => {
  const [free, booked, user] = [await newShowtime(2), await newShowtime(2), await newUser()];
  const { holdId } = (await hold(user, booked.id, booked.seatIds.slice(0, 1))).json();
  expect((await book(user, holdId)).statusCode).toBe(201);
  showing = [movie(newId())];
  await syncFilms({ replaceDemo: true });
  expect(await prisma.showtime.count({ where: { id: free.id } })).toBe(0);
  expect(await prisma.showtime.count({ where: { id: booked.id } })).toBe(1);
});

test('planning leaves a planned day alone, or fits films around it when asked', async () => {
  const { input } = await newShowtime(1, '2098-03-05T17:15');
  const day = {
    screenId: input.screenId, timezone: 'Asia/Kathmandu', date: '2098-03-05', format: '2D',
    films: [{ id: input.filmId, runtimeMin: 100 }], offset: 0, delay: 0,
  };
  expect(await planDay(day)).toBe(0);
  // 11:00 and 13:10 fit before the showing at 17:15, which ends at 19:25. Then 19:30 and 21:40.
  expect(await planDay(day, { fillGaps: true })).toBe(4);
  expect(await planDay({ ...day, date: '2098-03-06' })).toBe(6);
});

test('themes are always readable', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const part = parseInt(hex.slice(at, at + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (let i = 0; i < 500; i++) {
    const { bg, ink } = themeFromPixels(Uint8Array.from({ length: 9 }, () => randomInt(256)));
    const [dark, light] = [luminance(bg), luminance(ink)].sort((a, b) => a - b) as [number, number];
    expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(6.9);
  }
  expect(themeFromPixels(new Uint8Array())).toMatchObject({ bg: '#000000' });
});
