import type { Tx } from './prisma.js';

/** Every kind of background job and the data it carries. */
export interface Jobs {
  'payment.charge': { ref: string; amountCents: number; method: string };
  'payment.refund': { ref: string; amountCents: number };
  'email.booking_confirmed': { bookingId: string };
  'email.password_reset': { to: string; link: string; minutes: number };
}

/** Queues a job as part of the caller's transaction, so it exists only if the change does. */
export const enqueue = <T extends keyof Jobs>(tx: Tx, type: T, payload: Jobs[T]) =>
  tx.outbox.create({ data: { type, payload } });
