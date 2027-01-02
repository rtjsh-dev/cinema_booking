import { enqueue } from '../../shared/db/enqueue.js';
import { prisma } from '../../shared/db/prisma.js';
import { AppError } from '../../shared/errors/errors.js';
import { lockBooking, requestRefund } from '../bookings/service.js';
import type { ProviderEventType } from './provider.js';

export interface ProviderEvent {
  id: string;
  type: ProviderEventType;
  ref: string;
  amountCents: number;
}

export async function handleProviderEvent(event: ProviderEvent) {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.webhookEvent.createMany({ data: [{ providerEventId: event.id }], skipDuplicates: true });
    if (count === 0) return; // delivered before

    const known = await tx.payment.findUnique({ where: { providerRef: event.ref } });
    if (!known || known.amountCents !== event.amountCents) {
      throw new AppError(400, 'UNKNOWN_PAYMENT', 'No payment matches this reference and amount.');
    }
    const booking = (await lockBooking(tx, known.bookingId))!;
    // Read again under the lock: a cancellation may have changed it.
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: known.id } });
    const setStatus = (status: 'succeeded' | 'failed' | 'refunded') =>
      tx.payment.update({ where: { id: payment.id }, data: { status } });

    if (event.type === 'refund.succeeded') {
      if (payment.status === 'refund_pending') await setStatus('refunded');
      return;
    }
    if (payment.status !== 'processing') return;
    if (event.type === 'payment.failed') {
      await setStatus('failed');
      return;
    }
    if (booking.status !== 'pending') {
      // Paid after the booking expired or was cancelled. The seats may be someone else's now.
      await requestRefund(tx, payment);
      return;
    }
    await setStatus('succeeded');
    await tx.booking.update({ where: { id: booking.id }, data: { status: 'confirmed' } });
    await tx.showtimeSeat.updateMany({ where: { bookingId: booking.id }, data: { status: 'sold' } });
    await enqueue(tx, 'email.booking_confirmed', { bookingId: booking.id });
  });
}
