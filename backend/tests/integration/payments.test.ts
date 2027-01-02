import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { startJobs } from '../../src/jobs.js';
import { sign } from '../../src/modules/payments/signature.js';
import { prisma } from '../../src/shared/db/prisma.js';
import { app, call, countCodes, newBooking, newUser, pay, paymentEvent, statusOf, webhook } from './helpers.js';

const refundJobs = (ref: string) =>
  prisma.outbox.count({ where: { type: 'payment.refund', payload: { path: ['ref'], equals: ref } } });

describe('payments', () => {
  it('confirms once when the same webhook arrives 5 times', async () => {
    const user = await newUser();
    const { id } = await newBooking(user);
    await pay(user, id);
    const event = await paymentEvent(id);
    expect(countCodes(await Promise.all(Array.from({ length: 5 }, () => webhook(event))))).toEqual({ 204: 5 });
    expect(await statusOf(user, id)).toMatchObject({ status: 'confirmed', payment: 'succeeded' });
    const emails = await prisma.outbox.count({ where: { type: 'email.booking_confirmed', payload: { path: ['bookingId'], equals: id } } });
    expect(emails).toBe(1);
  });

  it('starts one payment when Pay is pressed several times', async () => {
    const user = await newUser();
    const { id } = await newBooking(user);
    const responses = await Promise.all(Array.from({ length: 6 }, () => pay(user, id)));
    expect(countCodes(responses)).toEqual({ 202: 1, 409: 5 });
    expect(await prisma.payment.count({ where: { bookingId: id } })).toBe(1);
  });

  it('refunds a payment that arrives after the booking was cancelled', async () => {
    const user = await newUser();
    const { id, showtime } = await newBooking(user);
    await pay(user, id);
    const event = await paymentEvent(id);
    expect((await call(user, 'POST', `/bookings/${id}/cancel`)).statusCode).toBe(204);
    await webhook(event);
    expect(await statusOf(user, id)).toMatchObject({ status: 'cancelled', payment: 'refund_pending' });
    expect(await prisma.showtimeSeat.count({ where: { showtimeId: showtime.id, status: 'sold' } })).toBe(0);
    expect(await refundJobs(event.ref)).toBe(1);
  });

  it('refunds and frees the seats when a paid booking is cancelled', async () => {
    const user = await newUser();
    const { id, showtime } = await newBooking(user);
    await pay(user, id);
    await webhook(await paymentEvent(id));
    await call(user, 'POST', `/bookings/${id}/cancel`);
    expect(await statusOf(user, id)).toMatchObject({ status: 'cancelled', payment: 'refund_pending' });
    expect(await prisma.showtimeSeat.count({ where: { showtimeId: showtime.id, status: 'available' } })).toBe(10);
    await webhook(await paymentEvent(id, 'refund.succeeded'));
    expect((await statusOf(user, id)).payment).toBe('refunded');
    expect((await call(user, 'POST', `/bookings/${id}/cancel`)).statusCode).toBe(409);
  });

  it('keeps the seats after a declined payment, so it can be tried again', async () => {
    const user = await newUser();
    const { id } = await newBooking(user);
    await pay(user, id);
    await webhook(await paymentEvent(id, 'payment.failed'));
    expect(await statusOf(user, id)).toMatchObject({ status: 'pending', payment: 'failed' });
    expect((await pay(user, id)).statusCode).toBe(202);
  });

  it('rejects webhooks with a bad signature, an old timestamp or the wrong amount', async () => {
    const user = await newUser();
    const { id } = await newBooking(user);
    await pay(user, id);
    const event = await paymentEvent(id);
    expect((await webhook(event, `t=1,v1=${'0'.repeat(64)}`)).statusCode).toBe(401);
    expect((await webhook(event, sign(JSON.stringify(event), Date.now() - 10 * 60_000))).statusCode).toBe(401);
    expect((await webhook({ ...event, amountCents: 1 })).statusCode).toBe(400);
    expect((await statusOf(user, id)).status).toBe('pending');
  });
});

describe('the whole purchase, with the worker running', () => {
  let stop: (() => Promise<unknown>) | undefined;
  afterAll(async () => {
    await stop?.();
    await app.close();
  });

  it('goes from payment to a confirmed ticket and an email', async () => {
    await app.listen({ port: 3999, host: '127.0.0.1' });
    stop = startJobs(app.log);
    const user = await newUser();
    const { id } = await newBooking(user);
    await pay(user, id, randomUUID());
    await expect.poll(async () => (await statusOf(user, id)).status, { timeout: 8_000 }).toBe('confirmed');
    const inbox = process.env.TEST_MAILPIT_URL ?? 'http://localhost:8025';
    await expect.poll(async () => {
      const response = await fetch(`${inbox}/api/v1/search?query=${encodeURIComponent(`to:${user.email}`)}`);
      return ((await response.json()) as { messages: { Subject: string }[] }).messages.map((mail) => mail.Subject);
    }, { timeout: 5_000 }).toEqual(['Your tickets for Test Film']);
  });
});
