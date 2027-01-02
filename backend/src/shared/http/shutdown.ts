import type { FastifyBaseLogger } from 'fastify';
import { prisma } from '../db/prisma.js';
import { redis } from '../redis/redis.js';

/** On SIGTERM or SIGINT: finish what is running, close connections, exit. */
export function onShutdown(log: FastifyBaseLogger, stop: () => Promise<unknown>) {
  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'shutting down');
    setTimeout(() => process.exit(1), 20_000).unref();
    await stop();
    await prisma.$disconnect();
    redis.disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
