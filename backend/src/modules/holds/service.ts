import { randomUUID } from 'node:crypto';
import { prisma } from '../../shared/db/prisma.js';
import { AppError, conflict, notFound } from '../../shared/errors/errors.js';
import { redis } from '../../shared/redis/redis.js';
import { publishSeats } from '../showtimes/live.js';

export const MAX_SEATS = 6;
const HOLD_SECONDS = 300;

export interface Hold {
  holdId: string;
  userId: string;
  showtimeId: string;
  seatIds: string[];
  expiresAt: string;
}

const seatKey = (seatId: string) => `hold:seat:${seatId}`;
const metaKey = (holdId: string) => `hold:meta:${holdId}`;
const userKey = (showtimeId: string, userId: string) => `hold:user:${showtimeId}:${userId}`;
/** Seats on hold for one showtime, scored by when the hold ends. */
const showtimeKey = (showtimeId: string) => `hold:showtime:${showtimeId}`;

// All or nothing. KEYS: user, meta, showtime set, then one per seat.
// ARGV: holdId, ttl, meta JSON, expiry in ms, then the seat ids.
const CREATE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return -1 end
for i = 4, #KEYS do
  if redis.call('EXISTS', KEYS[i]) == 1 then return 0 end
end
for i = 4, #KEYS do
  redis.call('SET', KEYS[i], ARGV[1], 'EX', ARGV[2])
  redis.call('ZADD', KEYS[3], ARGV[4], ARGV[i + 1])
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
redis.call('SET', KEYS[2], ARGV[3], 'EX', ARGV[2])
redis.call('EXPIRE', KEYS[3], ARGV[2])
return 1`;

// Frees only what still belongs to this hold. ARGV: holdId, then the seat ids.
const RELEASE = `
for i = 4, #KEYS do
  if redis.call('GET', KEYS[i]) == ARGV[1] then
    redis.call('DEL', KEYS[i])
    redis.call('ZREM', KEYS[3], ARGV[i - 2])
  end
end
if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('DEL', KEYS[1]) end
return redis.call('DEL', KEYS[2])`;

const keysOf = (hold: Hold) => [
  userKey(hold.showtimeId, hold.userId), metaKey(hold.holdId), showtimeKey(hold.showtimeId), ...hold.seatIds.map(seatKey),
];

export async function createHold(userId: string, showtimeId: string, requested: string[]): Promise<Hold> {
  const seatIds = [...new Set(requested)];
  const showtime = await prisma.showtime.findUnique({
    where: { id: showtimeId },
    select: { startsAt: true, seats: { where: { id: { in: seatIds } }, select: { status: true } } },
  });
  if (!showtime || showtime.seats.length !== seatIds.length) throw notFound('showtime or seat');
  if (showtime.startsAt <= new Date()) throw new AppError(410, 'SHOW_STARTED', 'This showing has already started.');
  if (showtime.seats.some((seat) => seat.status !== 'available')) throw seatUnavailable();

  const expiresAt = Date.now() + HOLD_SECONDS * 1000;
  const hold: Hold = { holdId: randomUUID(), userId, showtimeId, seatIds, expiresAt: new Date(expiresAt).toISOString() };
  const keys = keysOf(hold);
  const result = await redis.eval(
    CREATE, keys.length, ...keys, hold.holdId, HOLD_SECONDS, JSON.stringify(hold), expiresAt, ...seatIds,
  );
  if (result === -1) throw conflict('HOLD_EXISTS', 'You are already holding seats for this showing.');
  if (result === 0) throw seatUnavailable();
  await publishSeats(showtimeId, 'held', seatIds);
  return hold;
}

export const seatUnavailable = () =>
  conflict('SEAT_UNAVAILABLE', 'Someone just took one of those seats. Choose another.');

export async function getHold(holdId: string): Promise<Hold | null> {
  const raw = await redis.get(metaKey(holdId));
  return raw ? (JSON.parse(raw) as Hold) : null;
}

export async function getUserHold(userId: string, showtimeId: string): Promise<Hold | null> {
  const holdId = await redis.get(userKey(showtimeId, userId));
  return holdId ? getHold(holdId) : null;
}

/** Drops the hold without announcing free seats, for when a booking takes them over. */
export async function endHold(hold: Hold) {
  const keys = keysOf(hold);
  await redis.eval(RELEASE, keys.length, ...keys, hold.holdId, ...hold.seatIds);
}

export async function releaseHold(userId: string, holdId: string) {
  const hold = await getHold(holdId);
  if (!hold || hold.userId !== userId) return;
  await endHold(hold);
  await publishSeats(hold.showtimeId, 'free', hold.seatIds);
}

/** If Redis is down nothing shows as held, and PostgreSQL still refuses double bookings. */
export const heldSeats = (showtimeId: string): Promise<string[]> =>
  redis.zrangebyscore(showtimeKey(showtimeId), `(${Date.now()}`, '+inf').catch(() => []);
