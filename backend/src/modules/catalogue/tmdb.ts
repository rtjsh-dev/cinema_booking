import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { z } from 'zod';
import { config } from '../../shared/config/config.js';

const API = 'https://api.themoviedb.org/3';
const IMAGES = 'https://image.tmdb.org/t/p';
/** The site serves TMDB's pictures under its own address. See pictures.ts. */
export const LOCAL_IMAGES = '/tmdb';

// Node gives each address of a server a quarter of a second to answer. On a slow line that is too short, and nothing gets through.
setDefaultAutoSelectFamilyAttemptTimeout(5_000);

const NOW_SHOWING = 12;
const COMING_SOON = 8;
const CINEMA_RELEASES = [2, 3]; // limited and wide, as opposed to premieres, streaming, discs and TV
const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 100;
const RETRY_DELAY_MAX_MS = 1_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class RetryableError extends Error {}

/** Tries again on network trouble and on a busy or failing TMDB, but not on a definite answer. */
async function withRetries<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof RetryableError) || attempt >= MAX_RETRIES) throw error;
      await wait(Math.min(RETRY_DELAY_MS * 2 ** attempt, RETRY_DELAY_MAX_MS));
    }
  }
}

const ListSchema = z.object({ results: z.array(z.object({ id: z.number(), release_date: z.string().default('') })) });

const MovieSchema = z.object({
  id: z.number(),
  title: z.string(),
  tagline: z.string().nullish(),
  overview: z.string().nullish(),
  runtime: z.number().nullish(),
  release_date: z.string().nullish(),
  poster_path: z.string().nullish(),
  backdrop_path: z.string().nullish(),
  genres: z.array(z.object({ name: z.string() })),
  credits: z.object({
    cast: z.array(z.object({ name: z.string() })),
    crew: z.array(z.object({ name: z.string(), job: z.string() })),
  }),
  release_dates: z.object({
    results: z.array(z.object({
      iso_3166_1: z.string(),
      release_dates: z.array(z.object({ certification: z.string().nullish(), type: z.number() })),
    })),
  }),
});
type Movie = z.infer<typeof MovieSchema>;

export type TmdbFilm = NonNullable<ReturnType<typeof toFilm>>;

/** Returns null if TMDB does not know the address. Any other trouble is an error, to be tried again later. */
async function get<T>(path: string, params: Record<string, string>, schema: z.ZodType<T>): Promise<T | null> {
  // TMDB gives out a short API key, which goes in the address, and a long token, which goes in a header.
  const key = config.TMDB_TOKEN;
  const isShort = /^[0-9a-f]{32}$/i.test(key);
  const query = new URLSearchParams({ language: 'en-US', ...params, ...(isShort && { api_key: key }) });
  return withRetries(async () => {
    let response: Response;
    try {
      response = await fetch(`${API}${path}?${query}`, {
        headers: { accept: 'application/json', ...(!isShort && { authorization: `Bearer ${key}` }) },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new RetryableError(`Could not reach TMDB for ${path}`, { cause: error });
    }
    if (response.status === 404) return null;
    if (response.status === 401) throw new Error('TMDB refused the token. Check TMDB_TOKEN.');
    if (!response.ok) {
      const message = `TMDB answered ${response.status} for ${path}`;
      if (response.status === 429 || response.status >= 500) throw new RetryableError(message);
      throw new Error(message);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      throw new RetryableError(`TMDB sent an unreadable answer for ${path}`, { cause: error });
    }
    return schema.parse(body);
  });
}

/** The age rating in our region, or else the American one, which nearly every film has. */
function certificateOf({ release_dates }: Movie) {
  for (const region of [config.TMDB_REGION, 'US']) {
    const releases = release_dates.results.find((result) => result.iso_3166_1 === region)?.release_dates ?? [];
    const rated = releases.filter((release) => release.certification);
    const best = rated.find((release) => CINEMA_RELEASES.includes(release.type)) ?? rated[0];
    if (best?.certification) return best.certification;
  }
  return 'NR';
}

const slugOf = ({ id, title }: Movie) =>
  [...title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().matchAll(/[a-z0-9]+/g), id].join('-');

/** Our kind of film, or null if TMDB does not have enough about it yet to sell tickets. */
function toFilm(movie: Movie, releaseDate: string) {
  if (!movie.runtime || !movie.poster_path || !movie.backdrop_path || !movie.overview || !releaseDate) return null;
  return {
    tmdbId: movie.id,
    slug: slugOf(movie),
    title: movie.title,
    tagline: movie.tagline ?? '',
    synopsis: movie.overview,
    director: movie.credits.crew.filter((member) => member.job === 'Director').map((member) => member.name).join(', '),
    cast: movie.credits.cast.slice(0, 4).map((member) => member.name),
    genres: movie.genres.slice(0, 2).map((genre) => genre.name),
    certificate: certificateOf(movie),
    runtimeMin: movie.runtime,
    releaseDate: new Date(releaseDate),
    posterUrl: `${LOCAL_IMAGES}/w780${movie.poster_path}`,
    stillUrl: `${LOCAL_IMAGES}/w1280${movie.backdrop_path}`,
  };
}

const movie = (id: number) => get(`/movie/${id}`, { append_to_response: 'credits,release_dates' }, MovieSchema);

/** One film by its TMDB id, with the release date we already show. */
export async function readFilm(id: number, releaseDate: Date) {
  const found = await movie(id);
  return found && toFilm(found, releaseDate.toISOString().slice(0, 10));
}

/** What is in cinemas in our region now, and what opens next. */
export async function readProgramme() {
  const today = new Date().toISOString().slice(0, 10);
  const list = async (name: string) =>
    (await get(`/movie/${name}`, { region: config.TMDB_REGION, page: '1' }, ListSchema))?.results ?? [];
  const showing = await list('now_playing');
  const soon = await list('upcoming');

  const seen = new Set<number>();
  async function take(entries: typeof showing, count: number, dateOf: (listedDate: string) => string) {
    const films: TmdbFilm[] = [];
    for (const { id, release_date } of entries) {
      if (films.length === count) break;
      if (seen.has(id)) continue;
      seen.add(id);
      const details = await movie(id);
      const film = details && toFilm(details, dateOf(release_date));
      if (film) films.push(film);
    }
    return films;
  }
  return [
    // A film that is showing has opened, whatever its date says.
    ...await take(showing, NOW_SHOWING, (date) => (date && date < today ? date : today)),
    ...await take(soon.filter((entry) => entry.release_date > today), COMING_SOON, (date) => date),
  ];
}

/** Slow lines need a while for a large picture. */
export async function fetchPicture(size: string, file: string, signal?: AbortSignal) {
  const response = await fetch(`${IMAGES}/${size}/${file}`, { signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]) });
  if (!response.ok) throw new Error(`TMDB answered ${response.status} for a picture`);
  return Buffer.from(await response.arrayBuffer());
}

/** A small version of a poster, enough to see its colours. */
export const readPoster = (posterUrl: string) => fetchPicture('w154', posterUrl.slice(posterUrl.lastIndexOf('/') + 1));
