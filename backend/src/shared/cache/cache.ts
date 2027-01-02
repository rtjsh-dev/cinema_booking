import { redis } from '../redis/redis.js';

const inFlight = new Map<string, Promise<string>>();

async function readOrLoad(key: string, ttlSeconds: number, load: () => Promise<unknown>) {
  const hit = await redis.get(key).catch(() => null);
  if (hit !== null) return hit;
  const json = JSON.stringify(await load());
  await redis.set(key, json, 'EX', ttlSeconds).catch(() => undefined);
  return json;
}

/**
 * Returns JSON text, ready to send without parsing and serialising it again.
 * Requests that miss together share one load. If Redis is down, it just loads.
 */
export function cachedJson(name: string, ttlSeconds: number, load: () => Promise<unknown>): Promise<string> {
  const key = `cache:${name}`;
  let pending = inFlight.get(key);
  if (!pending) {
    pending = readOrLoad(key, ttlSeconds, load).finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  return pending;
}
