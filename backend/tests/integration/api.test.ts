import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { config } from '../../src/shared/config/config.js';
import { prisma } from '../../src/shared/db/prisma.js';
import { app, call, hold, newBooking, newShowtime, newUser } from './helpers.js';

const post = (path: string, payload?: object, cookie?: string, ip = '127.0.0.1') =>
  app.inject({
    method: 'POST', url: `/api/v1/auth/${path}`, remoteAddress: ip,
    ...(payload && { payload }), ...(cookie && { cookies: { refresh_token: cookie } }),
  });
const cookieOf = (response: Awaited<ReturnType<typeof post>>) => response.cookies.find((c) => c.name === 'refresh_token')!;
const account = () => ({ email: `${randomUUID()}@Example.com`, password: 'correct horse' });

describe('accounts', () => {
  it('registers, logs in, and keeps the refresh token away from scripts', async () => {
    const user = account();
    const registered = await post('register', user);
    expect(registered.statusCode).toBe(201);
    expect(cookieOf(registered)).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api/v1/auth' });
    expect((await post('register', user)).statusCode).toBe(409);
    expect((await post('login', { ...user, email: user.email.toUpperCase() })).statusCode).toBe(200);
    expect((await post('login', { ...user, password: 'wrong' })).statusCode).toBe(401);
    expect((await post('login', { ...user, email: 'nobody@example.com' })).statusCode).toBe(401);
  });

  it('rotates refresh tokens and ends the login when an old one is replayed', async () => {
    const first = cookieOf(await post('register', account())).value;
    const second = cookieOf(await post('refresh', undefined, first)).value;
    expect(second).not.toBe(first);
    // Within the grace period the old token still works, for responses that got lost.
    expect((await post('refresh', undefined, first)).statusCode).toBe(200);
    await prisma.refreshToken.updateMany({ where: { rotatedAt: { not: null } }, data: { rotatedAt: new Date(0) } });
    expect((await post('refresh', undefined, first)).statusCode).toBe(401);
    expect((await post('refresh', undefined, second)).statusCode).toBe(401);
  });

  it('resets a password once per link and ends every login', async () => {
    const user = account();
    const session = cookieOf(await post('register', user)).value;
    expect((await post('forgot-password', { email: 'nobody@example.com' })).statusCode).toBe(202);
    await post('forgot-password', { email: user.email });
    const job = await prisma.outbox.findFirstOrThrow({
      where: { type: 'email.password_reset', payload: { path: ['to'], equals: user.email.toLowerCase() } },
    });
    const token = (job.payload as { link: string }).link.split('#')[1]!;
    const reset = { token, password: 'a new password' };
    const responses = await Promise.all([post('reset-password', reset), post('reset-password', reset)]);
    expect(responses.map((r) => r.statusCode).sort()).toEqual([204, 410]);
    expect((await post('refresh', undefined, session)).statusCode).toBe(401);
    expect((await post('login', { ...user, password: 'a new password' })).statusCode).toBe(200);
  });

  it('limits login attempts per address and says when to come back', async () => {
    config.RATE_LIMITS = 'on';
    try {
      const ip = `10.0.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
      const attempts = [];
      for (let i = 0; i < 6; i++) attempts.push(await post('login', { email: 'x@example.com', password: 'x' }, undefined, ip));
      expect(attempts.map((r) => r.statusCode)).toEqual([401, 401, 401, 401, 401, 429]);
      expect(Number(attempts[5]!.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      config.RATE_LIMITS = 'off';
    }
  });
});

describe('catalogue', () => {
  it('lists showtimes by the calendar day at the cinema', async () => {
    // 00:15 in Kathmandu is still the previous day in UTC.
    const day = `21${String(Math.floor(Math.random() * 90) + 10)}-03-05`;
    const { id } = await newShowtime(4, `${day}T00:15`);
    const listed = (await call(null, 'GET', `/showtimes?date=${day}`)).json() as { id: string; seatsLeft: number }[];
    expect(listed.find((s) => s.id === id)).toMatchObject({ seatsLeft: 4, seatsTotal: 4, fromCents: 1000 });
  });

  it('answers 304 when the browser already has the current version', async () => {
    const { id } = await newShowtime();
    const first = await call(null, 'GET', `/showtimes/${id}`);
    const again = await app.inject({ url: `/api/v1/showtimes/${id}`, headers: { 'if-none-match': first.headers.etag as string } });
    expect(again.statusCode).toBe(304);
    expect(first.headers['cache-control']).toContain('max-age');
  });

  it('answers unknown and malformed ids clearly', async () => {
    expect((await call(null, 'GET', `/showtimes/${randomUUID()}`)).statusCode).toBe(404);
    expect((await call(null, 'GET', '/showtimes/nope')).json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('live seats', () => {
  it('tells viewers when seats are held and freed', async () => {
    const [{ id, seatIds }, user] = await Promise.all([newShowtime(), newUser()]);
    const server = await buildApp();
    const address = await server.listen({ port: 0, host: '127.0.0.1' });
    const response = await fetch(`${address}/api/v1/showtimes/${id}/live`);
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    let received = (await reader.read()).value ?? '';
    await new Promise((resolve) => setTimeout(resolve, 200)); // let the subscription reach Redis
    const { holdId } = (await hold(user, id, [seatIds[0]!])).json();
    await call(user, 'DELETE', `/holds/${holdId}`);
    while (!received.includes('free')) received += (await reader.read()).value;
    const events = [...received.matchAll(/data: (.*)/g)].map((match) => JSON.parse(match[1]!));
    expect(events).toEqual([{ status: 'held', seatIds: [seatIds[0]] }, { status: 'free', seatIds: [seatIds[0]] }]);
    // Must finish even though the stream is still open.
    await server.close();
  });
});

describe('admin', () => {
  it('is closed to customers', async () => {
    expect((await call(await newUser(), 'GET', '/admin/screens')).statusCode).toBe(403);
    expect((await call(null, 'GET', '/admin/screens')).statusCode).toBe(401);
  });

  it('will not overlap showings on a screen or remove one with bookings', async () => {
    const [admin, { id, input }] = await Promise.all([newUser('admin'), newShowtime()]);
    const add = (localStart: string) => call(admin, 'POST', '/admin/showtimes', { ...input, localStart });
    expect((await add('2099-01-10T20:30')).json().error.code).toBe('SCREEN_BUSY');
    expect((await add('2099-01-10T22:00')).statusCode).toBe(201);
    expect((await call(admin, 'DELETE', `/admin/showtimes/${id}`)).statusCode).toBe(204);
    expect((await add('2099-01-10T19:30')).statusCode).toBe(201);

    const { showtime } = await newBooking(await newUser());
    expect((await call(admin, 'DELETE', `/admin/showtimes/${showtime.id}`)).json().error.code).toBe('HAS_BOOKINGS');
  });
});
