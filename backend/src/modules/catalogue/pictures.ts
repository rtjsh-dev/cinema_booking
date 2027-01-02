import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { config } from '../../shared/config/config.js';
import { prisma } from '../../shared/db/prisma.js';
import { AppError, notFound } from '../../shared/errors/errors.js';
import { fetchPicture, LOCAL_IMAGES } from './tmdb.js';

const HOUR = 60 * 60_000;
/** TMDB allows keeping its pictures for six months. */
const STALE_MS = 150 * 24 * HOUR;
const AT_ONCE = 4;
/** With this many failures in a row TMDB is probably down. The next round tries again. */
const GIVE_UP_AFTER = 6;

/** The sizes the site asks for, in frontend/src/lib/pictures.ts. The first of each is what the home and ticket pages show first. */
const POSTERS = ['w342', 'w780'];
const STILLS = ['w300', 'w780', 'w1280'];
export const SIZES = [...new Set([...POSTERS, ...STILLS])] as [string, ...string[]];

/** Our own files only, finished or not, in case the folder is shared with something else. */
const OURS = /^w\d+-[\w-]+\.(jpg|png)(\.part-[\w-]+)?$/;
const pathOf = (name: string) => join(config.PICTURES_DIR, name);
const nameOf = (size: string, url: string) => `${size}-${url.slice(url.lastIndexOf('/') + 1)}`;

/** The file names of every picture the site can ask for, most urgent first. */
async function neededPictures() {
  const films = await prisma.film.findMany({
    where: { posterUrl: { startsWith: LOCAL_IMAGES } }, select: { posterUrl: true, stillUrl: true }, orderBy: { listed: 'desc' },
  });
  return [0, 1, 2].flatMap((rank) => films.flatMap(({ posterUrl, stillUrl }) => [
    ...POSTERS.slice(rank, rank + 1).map((size) => nameOf(size, posterUrl)),
    ...STILLS.slice(rank, rank + 1).map((size) => nameOf(size, stillUrl)),
  ]));
}

const downloads = new Map<string, Promise<Buffer>>();

/** Gets a picture from TMDB and keeps it. Asking again before it is there does not download it twice. */
function download(name: string, signal?: AbortSignal) {
  const save = async () => {
    const [size, file] = [name.slice(0, name.indexOf('-')), name.slice(name.indexOf('-') + 1)];
    const picture = await fetchPicture(size, file, signal);
    await mkdir(config.PICTURES_DIR, { recursive: true });
    // Renaming is all or nothing, so nobody ever reads half a picture.
    const part = `${pathOf(name)}.part-${randomUUID()}`;
    await writeFile(part, picture);
    await rename(part, pathOf(name));
    return picture;
  };
  const running = downloads.get(name) ?? save().finally(() => downloads.delete(name));
  downloads.set(name, running);
  return running;
}

/** A picture of one of our films. Anything else is refused, so nobody can fill the disk through us. */
export async function readPicture(size: string, file: string) {
  const name = nameOf(size, file);
  const kept = await readFile(pathOf(name)).catch(() => null);
  if (kept) return kept;
  if (!(await neededPictures()).includes(name)) throw notFound('picture');
  return download(name).catch(() => {
    throw new AppError(502, 'PICTURE_UNAVAILABLE', 'This picture could not be loaded. Try again in a moment.');
  });
}

/** Downloads the pictures we do not have yet, so visitors never wait for TMDB, and removes the ones that are no longer needed. */
export async function keepPictures(log: FastifyBaseLogger, signal: AbortSignal) {
  const needed = new Set(await neededPictures());
  await mkdir(config.PICTURES_DIR, { recursive: true });
  const kept = new Set<string>();
  for (const name of (await readdir(config.PICTURES_DIR)).filter((name) => OURS.test(name))) {
    const age = Date.now() - (await stat(pathOf(name)).catch(() => ({ mtimeMs: 0 }))).mtimeMs;
    // Another process may be writing a file we do not know yet, so only old ones go.
    if (age < (needed.has(name) ? STALE_MS : 24 * HOUR)) kept.add(name);
    else await rm(pathOf(name), { force: true });
  }

  const missing = [...needed].filter((name) => !kept.has(name));
  let [saved, failed, inARow] = [0, 0, 0];
  let err: unknown;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let name; !signal.aborted && inARow < GIVE_UP_AFTER && (name = missing.shift());) {
      try {
        await download(name, signal);
        saved += 1;
        inARow = 0;
      } catch (error) {
        err = error;
        failed += 1;
        inARow += 1;
      }
    }
  }));
  if (failed > 0 && !signal.aborted) log.warn({ saved, failed, err }, 'some pictures could not be downloaded from TMDB');
  else if (saved > 0) log.info({ saved }, 'pictures downloaded from TMDB');
  return { saved, failed };
}
