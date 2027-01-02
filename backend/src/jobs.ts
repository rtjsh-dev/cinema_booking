import type { FastifyBaseLogger } from 'fastify';
import { expireNextBooking } from './modules/bookings/service.js';
import { keepPictures } from './modules/catalogue/pictures.js';
import { refreshProgramme } from './modules/catalogue/sync.js';
import { runOutboxBatch } from './modules/notifications/outbox.js';
import { config } from './shared/config/config.js';
import { prisma } from './shared/db/prisma.js';

/** Runs `job` again `everyMs` after it finishes. Never overlaps with itself. */
function repeat(everyMs: number, job: () => Promise<unknown>, onError: (error: unknown) => void) {
  let stopped = false;
  let timer: NodeJS.Timeout;
  let running: Promise<void> = Promise.resolve();
  const run = () => {
    running = job().then(() => undefined, onError).finally(() => {
      if (!stopped) timer = setTimeout(run, everyMs);
    });
  };
  run();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}

async function deleteOldRows() {
  await prisma.$executeRaw`DELETE FROM idempotency_keys WHERE created_at < now() - interval '1 day'`;
  await prisma.$executeRaw`DELETE FROM refresh_tokens WHERE expires_at < now()`;
  await prisma.$executeRaw`DELETE FROM password_resets WHERE expires_at < now()`;
  await prisma.$executeRaw`DELETE FROM webhook_events WHERE received_at < now() - interval '30 days'`;
}

/** Safe to run in several processes at once. Returns a function that finishes current work and stops. */
export function startJobs(log: FastifyBaseLogger) {
  const failed = (job: string) => (err: unknown) => log.error({ err, job }, 'job loop failed');
  const stopping = new AbortController();
  const stops = [
    repeat(500, async () => {
      while (await runOutboxBatch(log)) { /* keep going while there is work */ }
    }, failed('outbox')),
    repeat(5_000, async () => {
      while (await expireNextBooking()) { /* keep going while there is work */ }
    }, failed('expiry')),
    repeat(60 * 60_000, deleteOldRows, failed('cleanup')),
  ];
  if (config.TMDB_TOKEN || config.AUTO_SCHEDULE) {
    stops.push(repeat(60_000, () => refreshProgramme(log), failed('programme')));
  }
  // Often, because the seed can add films at any time. It costs next to nothing when no picture is missing.
  if (config.TMDB_TOKEN) stops.push(repeat(60_000, () => keepPictures(log, stopping.signal), failed('pictures')));
  return () => {
    stopping.abort();
    return Promise.all(stops.map((stop) => stop()));
  };
}
