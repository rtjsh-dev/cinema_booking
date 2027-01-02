import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config/config.js';
import { AppError } from '../errors/errors.js';
import { redis } from '../redis/redis.js';

// Token bucket. KEYS[1]=bucket, ARGV[1]=capacity, ARGV[2]=tokens per second.
// Returns 0 when allowed, otherwise the seconds until the next token.
const TAKE_TOKEN = `
local cap, rate = tonumber(ARGV[1]), tonumber(ARGV[2])
local t = redis.call('TIME')
local now = tonumber(t[1]) + tonumber(t[2]) / 1000000
local d = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(d[1]) or cap
local ts = tonumber(d[2]) or now
tokens = math.min(cap, tokens + (now - ts) * rate)
local wait = 0
if tokens >= 1 then tokens = tokens - 1 else wait = math.ceil((1 - tokens) / rate) end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('EXPIRE', KEYS[1], math.ceil(cap / rate) + 1)
return wait`;

interface Limit {
  name: string;
  burst: number;
  perMinute: number;
  /** Whether to let requests through when Redis cannot be reached. */
  ifDown: 'allow' | 'block';
}

/** Counts per signed-in user when the route requires one, otherwise per IP address. */
export function rateLimit({ name, burst, perMinute, ifDown }: Limit) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (config.RATE_LIMITS === 'off') return;
    const who = request.user?.id ?? request.ip;
    let wait: number;
    try {
      wait = (await redis.eval(TAKE_TOKEN, 1, `rl:${name}:${who}`, burst, perMinute / 60)) as number;
    } catch {
      if (ifDown === 'allow') return;
      throw new AppError(503, 'UNAVAILABLE', 'The service is busy. Try again in a moment.', 5);
    }
    if (wait > 0) {
      reply.header('Retry-After', wait);
      throw new AppError(429, 'RATE_LIMITED', `Too many attempts. Try again in ${wait} seconds.`, wait);
    }
  };
}

/** For public read routes, which share one budget per address. */
export const publicReadLimit = rateLimit({ name: 'read', burst: 120, perMinute: 1200, ifDown: 'allow' });
