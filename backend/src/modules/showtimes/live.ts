import type { ServerResponse } from 'node:http';
import type { Redis } from 'ioredis';
import { AppError } from '../../shared/errors/errors.js';
import { createSubscriber, redis } from '../../shared/redis/redis.js';

export type LiveStatus = 'free' | 'held' | 'taken';

const PREFIX = 'seats:';
const HEARTBEAT_MS = 25_000;
const MAX_VIEWERS = 5_000;
const MAX_UNSENT_BYTES = 64 * 1024;

/** Tells everyone looking at this seat map. Best effort: clients also refetch now and then. */
export async function publishSeats(showtimeId: string, status: LiveStatus, seatIds: string[]) {
  if (seatIds.length === 0) return;
  await redis.publish(PREFIX + showtimeId, JSON.stringify({ status, seatIds })).catch(() => undefined);
}

/** Fans Redis messages out to open streams. One Redis connection serves the whole process. */
export class LiveSeats {
  private readonly viewers = new Map<string, Set<ServerResponse>>();
  private count = 0;
  private subscriber: Redis | undefined;
  private readonly heartbeat = setInterval(() => {
    for (const streams of this.viewers.values()) for (const stream of streams) this.write(stream, ': ping\n\n');
  }, HEARTBEAT_MS).unref();

  private write(stream: ServerResponse, text: string) {
    // A client that stopped reading must not fill our memory. It reconnects and refetches.
    if (stream.writableLength > MAX_UNSENT_BYTES) stream.destroy();
    else stream.write(text);
  }

  private subscribe() {
    if (this.subscriber) return;
    this.subscriber = createSubscriber();
    // On every connection, including the first one after Redis was down.
    this.subscriber.on('ready', () => this.subscriber?.psubscribe(`${PREFIX}*`).catch(() => undefined));
    this.subscriber.on('pmessage', (_pattern: string, channel: string, message: string) => {
      const streams = this.viewers.get(channel.slice(PREFIX.length));
      if (!streams) return;
      for (const stream of streams) this.write(stream, `data: ${message}\n\n`);
    });
  }

  assertRoom() {
    if (this.count >= MAX_VIEWERS) throw new AppError(503, 'UNAVAILABLE', 'Live updates are full right now.', 30);
  }

  add(showtimeId: string, stream: ServerResponse) {
    this.subscribe();
    const streams = this.viewers.get(showtimeId) ?? new Set();
    this.viewers.set(showtimeId, streams.add(stream));
    this.count++;
    stream.once('close', () => {
      this.count--;
      streams.delete(stream);
      if (streams.size === 0 && this.viewers.get(showtimeId) === streams) this.viewers.delete(showtimeId);
    });
    this.write(stream, 'retry: 3000\n\n');
  }

  close() {
    clearInterval(this.heartbeat);
    for (const streams of this.viewers.values()) for (const stream of streams) stream.end();
    this.subscriber?.disconnect();
  }
}
