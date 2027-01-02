import { randomInt, randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { BookingStatus, Prisma } from '../../generated/prisma/client.js';
import { enqueue } from '../../shared/db/enqueue.js';
import { prisma, type Tx } from '../../shared/db/prisma.js';
import { AppError, conflict, notFound } from '../../shared/errors/errors.js';
import { endHold, getHold, seatUnavailable } from '../holds/service.js';
import { publishSeats } from '../showtimes/live.js';
import { idempotent, savedResponse } from './idempotency.js';
import type { BookingSchema, PaymentMethod } from './schema.js';

const PAY_WITHIN_MS = 10 * 60_000;
const CANCEL_UNTIL_MS = 60 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I

const newCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

// ---- Reading ----

const details = {
  showtime: { include: { film: true, screen: { include: { cinema: true } } } },
  items: { include: { showtimeSeat: { include: { seat: true } } } },
  payments: { orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.BookingInclude;

function toView(booking: Prisma.BookingGetPayload<{ include: typeof details }>): z.infer<typeof BookingSchema> {
  const { showtime, items, payments } = booking;
  const { film, screen } = showtime;
  return {
    id: booking.id,
    code: booking.code,
    status: booking.status,
    totalCents: booking.totalCents,
    expiresAt: booking.expiresAt.toISOString(),
    createdAt: booking.createdAt.toISOString(),
    cancellable: isCancellable(booking.status, showtime.startsAt),
    showtime: {
      id: showtime.id, startsAt: showtime.startsAt.toISOString(), format: showtime.format, screen: screen.name, cinema: screen.cinema,
    },
    film,
    seats: items
      .map(({ priceCents, showtimeSeat: { seat } }) => ({
        label: `${seat.rowLabel}${seat.seatNumber}`, category: seat.category, priceCents, order: seat.y * 1000 + seat.x,
      }))
      .sort((a, b) => a.order - b.order),
    payment: payments[0]?.status ?? null,
  };
}

export async function getBooking(userId: string, id: string) {
  const booking = await prisma.booking.findFirst({ where: { id, userId }, include: details });
  if (!booking) throw notFound('booking');
  return toView(booking);
}

export async function listBookings(userId: string) {
  const bookings = await prisma.booking.findMany({
    where: { userId }, include: details, orderBy: { createdAt: 'desc' }, take: 50,
  });
  return bookings.map(toView);
}

// ---- Changing ----
// Lock order everywhere: the booking first, then its seats by id. That rules out deadlocks.

export async function createBooking(userId: string, holdId: string, key: string) {
  const id = { userId, key, request: ['booking', holdId] };
  type Response = { id: string };

  const earlier = await savedResponse<Response>(prisma, id);
  if (earlier) return earlier;
  const hold = await getHold(holdId);
  if (!hold || hold.userId !== userId) {
    // A duplicate request may have finished, and ended the hold, since the first check.
    const finished = await savedResponse<Response>(prisma, id);
    if (finished) return finished;
    throw new AppError(410, 'HOLD_EXPIRED', 'Your hold ran out. Choose your seats again.');
  }

  const { showtimeId, seatIds } = hold;
  const response = await idempotent<Response>(id, async (tx) => {
    const seats = await tx.$queryRaw<{ id: string; status: string; price_cents: number }[]>`
      SELECT id, status, price_cents FROM showtime_seats
      WHERE id = ANY(${seatIds}::uuid[]) AND showtime_id = ${showtimeId}::uuid
      ORDER BY id FOR UPDATE`;
    if (seats.length !== seatIds.length || seats.some((seat) => seat.status !== 'available')) throw seatUnavailable();

    const booking = await tx.booking.create({
      data: {
        userId,
        showtimeId,
        code: newCode(),
        totalCents: seats.reduce((sum, seat) => sum + seat.price_cents, 0),
        expiresAt: new Date(Date.now() + PAY_WITHIN_MS),
        items: { create: seats.map((seat) => ({ showtimeSeatId: seat.id, priceCents: seat.price_cents })) },
      },
    });
    await tx.showtimeSeat.updateMany({
      where: { id: { in: seatIds } },
      data: { status: 'reserved', bookingId: booking.id },
    });
    return { id: booking.id };
  });

  // PostgreSQL owns the seats from here on. If this fails, the hold simply runs out.
  await endHold(hold).catch(() => undefined);
  await publishSeats(showtimeId, 'taken', seatIds);
  return response;
}

interface LockedBooking {
  id: string;
  user_id: string;
  showtime_id: string;
  status: BookingStatus;
  total_cents: number;
  expires_at: Date;
}

export async function lockBooking(tx: Tx, id: string) {
  const [booking] = await tx.$queryRaw<LockedBooking[]>`
    SELECT id, user_id, showtime_id, status, total_cents, expires_at FROM bookings WHERE id = ${id}::uuid FOR UPDATE`;
  return booking;
}

async function lockOwnBooking(tx: Tx, userId: string, id: string) {
  const booking = await lockBooking(tx, id);
  if (!booking || booking.user_id !== userId) throw notFound('booking');
  return booking;
}

export async function payBooking(userId: string, id: string, method: z.infer<typeof PaymentMethod>, key: string) {
  await idempotent({ userId, key, request: ['pay', id, method] }, async (tx) => {
    const booking = await lockOwnBooking(tx, userId, id);
    if (booking.status !== 'pending' || booking.expires_at <= new Date()) {
      throw conflict('NOT_PAYABLE', 'This booking can no longer be paid.');
    }
    if (await tx.payment.count({ where: { bookingId: id, status: { in: ['processing', 'succeeded'] } } })) {
      throw conflict('PAYMENT_IN_PROGRESS', 'A payment for this booking is already being processed.');
    }
    const payment = await tx.payment.create({
      data: { bookingId: id, providerRef: randomUUID(), amountCents: booking.total_cents },
    });
    await enqueue(tx, 'payment.charge', { ref: payment.providerRef, amountCents: payment.amountCents, method });
    return { status: 'processing' };
  });
}

/** Gives the seats back. The caller holds the booking's lock and publishes the result after commit. */
async function release(tx: Tx, booking: LockedBooking, status: 'expired' | 'cancelled') {
  const seats = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM showtime_seats WHERE booking_id = ${booking.id}::uuid ORDER BY id FOR UPDATE`;
  await tx.bookingSeat.updateMany({ where: { bookingId: booking.id, releasedAt: null }, data: { releasedAt: new Date() } });
  await tx.showtimeSeat.updateMany({ where: { bookingId: booking.id }, data: { status: 'available', bookingId: null } });
  await tx.booking.update({ where: { id: booking.id }, data: { status } });
  return { showtimeId: booking.showtime_id, seatIds: seats.map((seat) => seat.id) };
}

const isCancellable = (status: BookingStatus, startsAt: Date) =>
  status === 'pending' || (status === 'confirmed' && startsAt.getTime() - Date.now() > CANCEL_UNTIL_MS);

export async function cancelBooking(userId: string, id: string) {
  const freed = await prisma.$transaction(async (tx) => {
    const booking = await lockOwnBooking(tx, userId, id);
    const { startsAt } = await tx.showtime.findUniqueOrThrow({ where: { id: booking.showtime_id }, select: { startsAt: true } });
    if (!isCancellable(booking.status, startsAt)) {
      throw conflict('NOT_CANCELLABLE', 'Bookings can be cancelled until one hour before the film.');
    }
    const paid = await tx.payment.findFirst({ where: { bookingId: id, status: 'succeeded' } });
    if (paid) await requestRefund(tx, paid);
    return release(tx, booking, 'cancelled');
  });
  await publishSeats(freed.showtimeId, 'free', freed.seatIds);
}

export async function requestRefund(tx: Tx, payment: { id: string; providerRef: string; amountCents: number }) {
  await tx.payment.update({ where: { id: payment.id }, data: { status: 'refund_pending' } });
  await enqueue(tx, 'payment.refund', { ref: payment.providerRef, amountCents: payment.amountCents });
}

/** Expires one overdue booking. Returns false when there are none left. */
export async function expireNextBooking() {
  const freed = await prisma.$transaction(async (tx) => {
    // SKIP LOCKED lets several workers share the queue and leaves bookings being paid alone.
    const [booking] = await tx.$queryRaw<LockedBooking[]>`
      SELECT id, user_id, showtime_id, status, total_cents, expires_at FROM bookings
      WHERE status = 'pending' AND expires_at <= now()
      ORDER BY expires_at LIMIT 1 FOR UPDATE SKIP LOCKED`;
    return booking ? release(tx, booking, 'expired') : null;
  });
  if (!freed) return false;
  await publishSeats(freed.showtimeId, 'free', freed.seatIds);
  return true;
}
