import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { keepPictures } from '../../src/modules/catalogue/pictures.js';
import { config } from '../../src/shared/config/config.js';
import { prisma } from '../../src/shared/db/prisma.js';
import { app } from './helpers.js';

let id: string;
let calls: string[];
let broken: (call: number) => boolean;
const get = (url: string) => app.inject({ method: 'GET', url });
const asked = () => calls.filter((path) => path.includes(id)).sort();
const files = async () => (await readdir(config.PICTURES_DIR)).filter((name) => name.includes(id)).sort();
const keep = () => keepPictures(app.log, new AbortController().signal);

const newFilm = (name: string) => prisma.film.create({
  data: {
    slug: name, title: 'Real Film', tagline: '', synopsis: '', director: '', cast: [], genres: [], certificate: 'U', runtimeMin: 100,
    releaseDate: new Date(), posterUrl: `/tmdb/w780/p${name}.jpg`, stillUrl: `/tmdb/w1280/s${name}.jpg`, theme: {},
  },
});

beforeEach(async () => {
  await rm(config.PICTURES_DIR, { recursive: true, force: true });
  [id, calls, broken] = [randomUUID(), [], () => false];
  await newFilm(id);
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(new URL(url).pathname.replace('/t/p/', ''));
    const fails = broken(calls.length);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return fails ? new Response('', { status: 503 }) : new Response(url);
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await prisma.film.deleteMany({ where: { slug: { startsWith: id } } });
  await rm(config.PICTURES_DIR, { recursive: true, force: true });
});

test('every size is downloaded ahead, once, and then served without TMDB', async () => {
  const all = [`w1280/s${id}.jpg`, `w300/s${id}.jpg`, `w342/p${id}.jpg`, `w780/p${id}.jpg`, `w780/s${id}.jpg`];
  await keep();
  expect(asked()).toEqual(all);
  await keep();
  for (const path of all) {
    const response = await get(`/tmdb/${path}`);
    expect(response.statusCode).toBe(200);
    expect(response.headers).toMatchObject({ 'content-type': 'image/jpeg', 'cache-control': expect.stringContaining('immutable') });
    expect(response.body).toBe(`https://image.tmdb.org/t/p/${path}`);
  }
  expect(asked()).toEqual(all);
});

test('a picture that is not there yet is downloaded once, however many people ask', async () => {
  const answers = await Promise.all(Array.from({ length: 5 }, () => get(`/tmdb/w342/p${id}.jpg`)));
  expect(answers.map((answer) => answer.statusCode)).toEqual([200, 200, 200, 200, 200]);
  expect(asked()).toEqual([`w342/p${id}.jpg`]);
  expect(await files()).toEqual([`w342-p${id}.jpg`]);
});

test('only pictures of our films are fetched', async () => {
  for (const path of [`w342/x${id}.jpg`, `w342/s${id}.jpg`]) expect((await get(`/tmdb/${path}`)).statusCode).toBe(404);
  for (const path of [`original/p${id}.jpg`, `w342/p${id}.svg`, 'w342/..%2F..%2Fpackage.jpg', 'w342/%2e%2e%2fpackage.json']) {
    expect((await get(`/tmdb/${path}`)).statusCode).toBe(400);
  }
  expect(calls).toEqual([]);
});

test('trouble at TMDB is not remembered', async () => {
  broken = () => true;
  const failed = await get(`/tmdb/w342/p${id}.jpg`);
  expect(failed.statusCode).toBe(502);
  expect(failed.headers['cache-control']).toBeUndefined();
  expect((await keep()).failed).toBeGreaterThan(0);
  expect(await files()).toEqual([]);
  broken = () => false;
  expect((await get(`/tmdb/w342/p${id}.jpg`)).statusCode).toBe(200);
});

test('on a shaky line the round goes on, and the next one gets the rest', async () => {
  for (const name of ['-2', '-3', '-4', '-5']) await newFilm(id + name);
  broken = (call) => call % 2 === 0;
  expect((await keep()).failed).toBeGreaterThan(6);
  expect(asked()).toHaveLength(25);
  expect((await files()).length).toBeLessThan(25);
  broken = () => false;
  await keep();
  expect(await files()).toHaveLength(25);
});

test('old and unneeded pictures go, new and foreign files stay', async () => {
  await mkdir(config.PICTURES_DIR, { recursive: true });
  const days = (count: number) => new Date(Date.now() - count * 86_400_000);
  for (const [name, age] of [[`w342-p${id}.jpg`, 151], [`w780-p${id}.jpg`, 149], [`w342-gone${id}.jpg`, 2], [`w342-new${id}.jpg`, 0], [`notes-${id}.txt`, 900]] as const) {
    await writeFile(join(config.PICTURES_DIR, name), 'old');
    await utimes(join(config.PICTURES_DIR, name), days(age), days(age));
  }
  await keep();
  expect(await files()).toEqual([`notes-${id}.txt`, `w1280-s${id}.jpg`, `w300-s${id}.jpg`, `w342-new${id}.jpg`, `w342-p${id}.jpg`, `w780-p${id}.jpg`, `w780-s${id}.jpg`]);
  expect(asked()).toEqual([`w1280/s${id}.jpg`, `w300/s${id}.jpg`, `w342/p${id}.jpg`, `w780/s${id}.jpg`]);
});
