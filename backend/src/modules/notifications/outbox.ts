import type { FastifyBaseLogger } from 'fastify';
import type { Jobs } from '../../shared/db/enqueue.js';
import { prisma } from '../../shared/db/prisma.js';
import { mockProvider } from '../payments/provider.js';
import { sendBookingConfirmed, sendPasswordReset } from './service.js';

const BATCH = 10;
const LEASE_SECONDS = 60;
const MAX_ATTEMPTS = 10;

const handlers: { [T in keyof Jobs]: (payload: Jobs[T]) => Promise<unknown> } = {
  'payment.charge': mockProvider.charge,
  'payment.refund': mockProvider.refund,
  'email.booking_confirmed': ({ bookingId }) => sendBookingConfirmed(bookingId),
  'email.password_reset': sendPasswordReset,
};

interface Job {
  id: bigint;
  type: keyof Jobs;
  payload: Jobs[keyof Jobs];
  attempts: number;
}

/**
 * Takes due jobs and runs them. A job is leased, not locked, so slow network calls hold no
 * transaction open, and if the worker dies the job comes back when the lease ends.
 * Jobs can therefore run twice: webhooks are deduplicated, an email may be repeated.
 */
export async function runOutboxBatch(log: FastifyBaseLogger) {
  const jobs = await prisma.$queryRaw<Job[]>`
    UPDATE outbox SET attempts = attempts + 1, next_attempt_at = now() + make_interval(secs => ${LEASE_SECONDS}::int)
    WHERE id IN (
      SELECT id FROM outbox WHERE next_attempt_at <= now() AND attempts < ${MAX_ATTEMPTS}
      ORDER BY next_attempt_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED)
    RETURNING id, type, payload, attempts`;

  await Promise.all(jobs.map(async (job) => {
    try {
      const handler = handlers[job.type] as ((payload: Job['payload']) => Promise<unknown>) | undefined;
      if (!handler) throw new Error(`no handler for ${job.type}`);
      await handler(job.payload);
      await prisma.outbox.delete({ where: { id: job.id } });
    } catch (error) {
      const final = job.attempts >= MAX_ATTEMPTS;
      log[final ? 'error' : 'warn']({ err: error, job: job.type, attempt: job.attempts }, final ? 'job given up' : 'job failed, will retry');
      await prisma.outbox.update({
        where: { id: job.id },
        data: {
          lastError: String(error).slice(0, 500),
          nextAttemptAt: new Date(Date.now() + Math.min(2 ** job.attempts, 600) * 1000),
        },
      });
    }
  }));
  return jobs.length;
}
