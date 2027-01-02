import { randomUUID } from 'node:crypto';
import type { InjectOptions } from 'fastify';
import { buildApp } from '../../src/app.js';
import { sign } from '../../src/modules/payments/signature.js';
import { createShowtime } from '../../src/modules/showtimes/service.js';
import { prisma } from '../../src/shared/db/prisma.js';
import { signAccessToken } from '../../src/shared/http/auth.js';

export const app = await buildApp();

export async function newUser(role: 'customer' | 'admin' = 'customer') {
  const user = await prisma.user.create({ data: { email: `${randomUUID()}@example.com`, passwordHash: 'x', role } });
  return { ...user, token: await signAccessToken(user) };
}
export type TestUser = Awaited<ReturnType<typeof newUser>>;

/** A showtime of its own screen, so tests cannot get in each other's way. */
export async function newShowtime(seatCount = 10, localStart = '2099-01-10T19:30') {
  const film = await prisma.film.create({
    data: {
      slug: randomUUID(), title: 'Test Film', tagline: '', synopsis: '', director: '', cast: [], genres: [],
      certificate: 'U', runtimeMin: 100, releaseDate: new Date(), posterUrl: '', stillUrl: '', theme: {},
    },
  });
  const screen = await prisma.screen.create({
    data: {
      name: 'Screen 1',
      cinema: { create: { slug: randomUUID(), name: 'Test', city: 'Test', address: 'Test', timezone: 'Asia/Kathmandu' } },
      seats: {
        create: Array.from({ length: seatCount }, (_, i) => ({ rowLabel: 'A', seatNumber: i + 1, x: i, y: 0, category: 'standard' as const })),
      },
    },
  });
  const input = { filmId: film.id, screenId: screen.id, localStart, format: '2D', standardCents: 1000, premiumCents: 2000 };
  const id = (await prisma.$transaction((tx) => createShowtime(tx, input)))!;
  const seats = await prisma.showtimeSeat.findMany({ where: { showtimeId: id }, orderBy: { seat: { seatNumber: 'asc' } } });
  return { id, seatIds: seats.map((seat) => seat.id), input };
}

type Method = 'GET' | 'POST' | 'DELETE';
export function call(user: TestUser | null, method: Method, path: string, payload?: object, key?: string) {
  const headers: Record<string, string> = {};
  if (user) headers.authorization = `Bearer ${user.token}`;
  if (key) headers['idempotency-key'] = key;
  return app.inject({ method, url: `/api/v1${path}`, headers, ...(payload && { payload }) } as InjectOptions);
}

export const hold = (user: TestUser, showtimeId: string, seatIds: string[]) =>
  call(user, 'POST', `/showtimes/${showtimeId}/holds`, { seatIds });

export const book = (user: TestUser, holdId: string, key: string = randomUUID()) =>
  call(user, 'POST', '/bookings', { holdId }, key);

export async function newBooking(user: TestUser, seatCount = 2) {
  const showtime = await newShowtime();
  const { holdId } = (await hold(user, showtime.id, showtime.seatIds.slice(0, seatCount))).json();
  const { id } = (await book(user, holdId)).json() as { id: string };
  return { id, showtime };
}

export const pay = (user: TestUser, id: string, key: string = randomUUID()) =>
  call(user, 'POST', `/bookings/${id}/pay`, { method: 'test_approve' }, key);

export function webhook(event: object, signature?: string) {
  const payload = JSON.stringify(event);
  return app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/payments',
    headers: { 'content-type': 'application/json', 'x-signature': signature ?? sign(payload) },
    payload,
  });
}

export async function paymentEvent(bookingId: string, type = 'payment.succeeded') {
  const payment = await prisma.payment.findFirstOrThrow({ where: { bookingId }, orderBy: { createdAt: 'desc' } });
  return { id: `evt_${randomUUID()}`, type, ref: payment.providerRef, amountCents: payment.amountCents };
}

export const statusOf = async (user: TestUser, id: string) =>
  (await call(user, 'GET', `/bookings/${id}`)).json() as { status: string; payment: string | null; code: string };

export const countCodes = (responses: { statusCode: number }[]) =>
  responses.reduce<Record<number, number>>((counts, { statusCode }) => ({ ...counts, [statusCode]: (counts[statusCode] ?? 0) + 1 }), {});
