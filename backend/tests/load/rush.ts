// Starts the production build against the test database and measures two things:
// how fast it serves people browsing, and whether 500 people after 160 seats ever double book.
// Run with: npm run build && npm run load
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 3998;
const BASE = `http://127.0.0.1:${PORT}`;
const READ_SECONDS = 10;
const READERS = 100;
const BUYERS = 500;
const SEATS = 160;

Object.assign(process.env, {
  NODE_ENV: 'test', LOG_LEVEL: 'error', PORT: String(PORT), RATE_LIMITS: 'off', INLINE_WORKER: 'false',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5433/cinema_test',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
});

const { newShowtime, newUser, app } = await import('../integration/helpers.js');
const { prisma } = await import('../../src/shared/db/prisma.js');
const { redis } = await import('../../src/shared/redis/redis.js');

const server = spawn(process.execPath, ['dist/server.js'], { stdio: 'inherit' });
const latencies: number[] = [];
let errors = 0;

async function request(path: string, init?: RequestInit) {
  const start = performance.now();
  const response = await fetch(BASE + path, init);
  const body: unknown = response.status === 204 ? null : await response.json();
  latencies.push(performance.now() - start);
  if (response.status >= 500) errors++;
  return { status: response.status, body };
}

function report(name: string, seconds: number) {
  latencies.sort((a, b) => a - b);
  const at = (share: number) => latencies[Math.floor(latencies.length * share)]?.toFixed(1);
  console.log(`${name}: ${latencies.length} requests, ${Math.round(latencies.length / seconds)}/s, p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, p99 ${at(0.99)} ms, server errors ${errors}`);
  latencies.length = 0;
  errors = 0;
}

try {
  while (!(await fetch(`${BASE}/ready`).then((r) => r.ok, () => false))) await sleep(100);
  const showtime = await newShowtime(SEATS);
  const today = '2099-01-10';

  const paths = ['/films', '/cinemas', `/showtimes?date=${today}`, `/showtimes/${showtime.id}`, `/showtimes/${showtime.id}/availability`];
  const end = performance.now() + READ_SECONDS * 1000;
  await Promise.all(Array.from({ length: READERS }, async (_, reader) => {
    for (let i = reader; performance.now() < end; i++) await request(`/api/v1${paths[i % paths.length]}`);
  }));
  report('Browsing', READ_SECONDS);

  const buyers = await Promise.all(Array.from({ length: BUYERS }, () => newUser()));
  const started = performance.now();
  await Promise.all(buyers.map(async ({ token }) => {
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    for (;;) {
      const { body } = await request(`/api/v1/showtimes/${showtime.id}/availability`);
      const { taken, held } = body as { taken: string[]; held: string[] };
      if (taken.length === SEATS) return;
      const gone = new Set([...taken, ...held]);
      const free = showtime.seatIds.filter((id) => !gone.has(id));
      if (free.length === 0) { await sleep(50); continue; }
      const seatIds = free.sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * 3));
      const hold = await request(`/api/v1/showtimes/${showtime.id}/holds`, { method: 'POST', headers, body: JSON.stringify({ seatIds }) });
      if (hold.status !== 201) continue;
      const { holdId } = hold.body as { holdId: string };
      const booking = await request('/api/v1/bookings', {
        method: 'POST', headers: { ...headers, 'idempotency-key': randomUUID() }, body: JSON.stringify({ holdId }),
      });
      if (booking.status === 201) return;
    }
  }));
  report(`Rush (${BUYERS} people, ${SEATS} seats)`, (performance.now() - started) / 1000);

  const [result] = await prisma.$queryRaw<{ booked: number; doubled: number }[]>`
    SELECT count(*)::int AS booked, (count(*) - count(DISTINCT bs.showtime_seat_id))::int AS doubled
    FROM booking_seats bs JOIN bookings b ON b.id = bs.booking_id
    WHERE b.showtime_id = ${showtime.id}::uuid AND bs.released_at IS NULL`;
  console.log(`Seats booked: ${result!.booked} of ${SEATS}. Double bookings: ${result!.doubled}.`);
  if (result!.doubled !== 0 || result!.booked !== SEATS) process.exitCode = 1;
} finally {
  const stopped = new Promise((resolve) => server.once('exit', resolve));
  server.kill('SIGTERM');
  console.log(`Server exit code after SIGTERM: ${await stopped}`);
  await app.close();
  await prisma.$disconnect();
  redis.disconnect();
}
