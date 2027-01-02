import { Redis } from 'ioredis';
import { config } from '../config/config.js';

function connect(enableOfflineQueue: boolean) {
  const client = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 3_000, commandTimeout: 2_000, enableOfflineQueue });
  // ioredis reconnects by itself; without a listener each attempt would crash the process.
  client.on('error', () => undefined);
  return client;
}

// Without the offline queue, commands fail at once while Redis is down, so callers can fall back
// to PostgreSQL instead of making people wait for a reconnect.
export const redis = connect(false);

/** Pub/sub needs a connection of its own. */
export const createSubscriber = () => connect(true);

/** Resolves once Redis is connected, or after three seconds without it. */
export const redisStarted = () =>
  redis.status === 'ready'
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3_000);
        redis.once('ready', () => {
          clearTimeout(timer);
          resolve();
        });
      });
