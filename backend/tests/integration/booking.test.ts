import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { expireNextBooking } from '../../src/modules/bookings/service.js';
import { prisma } from '../../src/shared/db/prisma.js';
import { redis } from '../../src/shared/redis/redis.js';
import { book, call, countCodes, hold, newBooking, newShowtime, newUser, statusOf } from './helpers.js';

const users = (count: number) => Promise.all(Array.from({ length: count }, () => newUser()));
const availability = async (id: string) =>
  (await call(null, 'GET', `/showtimes/${id}/availability`)).json() as { taken: string[]; held: string[] };

describe('holds', () => {
  it('gives one seat to exactly one of 100 people asking at once', async () => {
    const [{ id, seatIds }, people] = await Promise.all([newShowtime(), users(100)]);
    const responses = await Promise.all(people.map((user) => hold(user, id, [seatIds[0]!])));
    expect(countCodes(responses)).toEqual({ 201: 1, 409: 99 });
  });

  it('holds all requested seats or none', async () => {
    const [{ id, seatIds }, [first, second]] = await Promise.all([newShowtime(), users(2)]);
    await hold(first!, id, [seatIds[1]!]);
    expect((await hold(second!, id, seatIds.slice(0, 3))).json().error.code).toBe('SEAT_UNAVAILABLE');
    expect((await availability(id)).held).toEqual([seatIds[1]]);
  });

  it('allows one hold per person per showtime, and frees seats on release', async () => {
    const [{ id, seatIds }, user] = await Promise.all([newShowtime(), newUser()]);
    const { holdId } = (await hold(user, id, [seatIds[0]!])).json();
    expect((await hold(user, id, [seatIds[1]!])).json().error.code).toBe('HOLD_EXISTS');
    expect((await call(user, 'GET', `/showtimes/${id}/hold`)).json().holdId).toBe(holdId);
    await call(user, 'DELETE', `/holds/${holdId}`);
    expect((await call(user, 'GET', `/showtimes/${id}/hold`)).json()).toBeNull();
    expect((await availability(id)).held).toEqual([]);
    expect((await hold(user, id, [seatIds[1]!])).statusCode).toBe(201);
  });

  it('ignores someone else releasing the hold', async () => {
    const [{ id, seatIds }, [owner, other]] = await Promise.all([newShowtime(), users(2)]);
    const { holdId } = (await hold(owner!, id, [seatIds[0]!])).json();
    await call(other!, 'DELETE', `/holds/${holdId}`);
    expect((await availability(id)).held).toEqual([seatIds[0]]);
  });

  it('refuses more than 6 seats, seats of another showtime, and showings that have started', async () => {
    const [a, b, past, user] = await Promise.all([newShowtime(), newShowtime(), newShowtime(2, '2020-01-01T10:00'), newUser()]);
    expect((await hold(user, a.id, a.seatIds.slice(0, 7))).statusCode).toBe(400);
    expect((await hold(user, a.id, [b.seatIds[0]!])).statusCode).toBe(404);
    expect((await hold(user, past.id, [past.seatIds[0]!])).statusCode).toBe(410);
  });
});

describe('bookings', () => {
  it('sells a seat once when 50 people book it at once and Redis let them all through', async () => {
    const [{ id, seatIds }, people] = await Promise.all([newShowtime(), users(50)]);
    const holds = people.map((user) => ({ holdId: randomUUID(), userId: user.id, showtimeId: id, seatIds: [seatIds[0]!], expiresAt: '' }));
    await Promise.all(holds.map((h) => redis.set(`hold:meta:${h.holdId}`, JSON.stringify(h), 'EX', 60)));
    const responses = await Promise.all(people.map((user, i) => book(user, holds[i]!.holdId)));
    expect(countCodes(responses)).toEqual({ 201: 1, 409: 49 });
  });

  it('does not deadlock when bookings want overlapping seats in different orders', async () => {
    const [{ id, seatIds }, people] = await Promise.all([newShowtime(6), users(20)]);
    const holds = people.map((user, i) => ({
      holdId: randomUUID(), userId: user.id, showtimeId: id, expiresAt: '', seatIds: i % 2 ? seatIds : seatIds.toReversed(),
    }));
    await Promise.all(holds.map((h) => redis.set(`hold:meta:${h.holdId}`, JSON.stringify(h), 'EX', 60)));
    const responses = await Promise.all(people.map((user, i) => book(user, holds[i]!.holdId)));
    expect(countCodes(responses)).toEqual({ 201: 1, 409: 19 });
  });

  it('creates one booking for the same key sent 10 times at once', async () => {
    const [{ id, seatIds }, user] = await Promise.all([newShowtime(), newUser()]);
    const { holdId } = (await hold(user, id, seatIds.slice(0, 2))).json();
    const key = randomUUID();
    const responses = await Promise.all(Array.from({ length: 10 }, () => book(user, holdId, key)));
    expect(countCodes(responses)).toEqual({ 201: 10 });
    expect(new Set(responses.map((r) => r.json().id)).size).toBe(1);
    expect(await prisma.booking.count({ where: { userId: user.id } })).toBe(1);
    expect((await book(user, randomUUID(), key)).statusCode).toBe(422);
  });

  it('refuses a hold that ran out or belongs to someone else', async () => {
    const [{ id, seatIds }, [owner, other]] = await Promise.all([newShowtime(), users(2)]);
    const { holdId } = (await hold(owner!, id, [seatIds[0]!])).json();
    expect((await book(other!, holdId)).statusCode).toBe(410);
    await redis.del(`hold:meta:${holdId}`);
    expect((await book(owner!, holdId)).statusCode).toBe(410);
  });

  it('hides bookings from everyone but their owner', async () => {
    const [owner, other] = await users(2);
    const { id } = await newBooking(owner!);
    for (const [method, path] of [['GET', ''], ['POST', '/cancel']] as const) {
      expect((await call(other!, method, `/bookings/${id}${path}`)).statusCode).toBe(404);
    }
    const payment = await call(other!, 'POST', `/bookings/${id}/pay`, { method: 'test_approve' }, randomUUID());
    expect(payment.statusCode).toBe(404);
    expect((await call(null, 'GET', `/bookings/${id}`)).statusCode).toBe(401);
  });

  it('expires unpaid bookings and lets the next person buy the seats', async () => {
    const [user, next] = await users(2);
    const { id, showtime } = await newBooking(user!, 2);
    expect((await availability(showtime.id)).taken).toHaveLength(2);
    await prisma.booking.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    while (await expireNextBooking());
    expect((await statusOf(user!, id)).status).toBe('expired');
    expect((await availability(showtime.id)).taken).toEqual([]);
    const { holdId } = (await hold(next!, showtime.id, showtime.seatIds.slice(0, 2))).json();
    expect((await book(next!, holdId)).statusCode).toBe(201);
  });
});
