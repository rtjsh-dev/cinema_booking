# Event Ticket Booking System: Project Spec

> **This is the original plan, kept for reference.** The project became a cinema booking site: see the [README](../README.md).

Two-developer portfolio project · TypeScript, PostgreSQL, Redis · Intermediate level

## 1. Overview

We are building a backend where users browse events, pick seats on a seat map, hold them for a few minutes, pay through a mock provider and receive a confirmation email. The hard part, and the reason it is worth showing, is staying correct when hundreds of people want the same seats at once.

**Goals**

- A seat is never sold twice, even under load or after a crash.
- A retried request never creates a second booking or a second charge.
- Abandoned holds and unpaid bookings free their seats automatically.
- Both developers can explain every design decision in an interview.

**Out of scope for version 1:** real payments, a polished frontend, microservices, multiple currencies, discount codes.

**Roles**

| Role | Can do |
| --- | --- |
| Guest | Browse events and seat maps |
| Customer | Join queue, hold seats, book, pay, cancel |
| Organizer | Create venues and events, set prices, publish, view sales |

## 2. Features and rules

- **Auth:** register, login, refresh, logout. Passwords hashed with argon2. Short-lived JWT access token (15 minutes) and rotating refresh token.
- **Venues and seat maps:** a venue has sections, rows and numbered seats, each with a category such as VIP or regular.
- **Events:** draft, then published, then optionally cancelled. Publishing copies the venue’s seats into the event’s inventory with a price per category.
- **Holds:** up to 6 seats, all or nothing, 5 minutes, one active hold per user per event.
- **Booking:** turns a hold into a pending booking with 10 minutes to pay.
- **Payment:** mock provider that succeeds, fails or delays, and reports back by signed webhook.
- **Email:** confirmation after successful payment.
- **Waiting queue:** switched on per event for high-demand sales.

## 3. Tech stack

| Area | Choice | Why |
| --- | --- | --- |
| Runtime | Node.js LTS, TypeScript in strict mode | Type safety |
| HTTP | Fastify | Fast, simple plugins, you see how things work |
| Database | PostgreSQL | Transactions and row locks |
| Data access | Prisma ORM 7 | Typed client and migrations, raw SQL for row locks |
| Cache and coordination | Redis with ioredis | TTLs, Lua scripts |
| Jobs | BullMQ | Retries and scheduled jobs |
| Validation | Zod | One schema for types and checks |
| Tests | Vitest and Testcontainers | Real Postgres and Redis in tests |
| Load tests | k6 | Proof for the README |
| Local email | Mailpit | See emails without sending them |
| Logs and docs | Pino, OpenAPI (@fastify/swagger) | Debugging and a browsable API |

## 4. Architecture

One codebase, two processes: an **API** process and a **worker** process. This is a modular monolith.

```
Client -> API (Fastify) -> PostgreSQL   (source of truth)
                        -> Redis        (holds, queue, limits, jobs)
Mock payment provider -> webhook -> API
Worker -> expiry, queue admission, outbox -> email
```

**The most important rule:** Redis makes things fast and fair, but PostgreSQL decides who owns a seat. If Redis restarts and loses every hold, users may have to reselect seats, but no seat can be sold twice.

**Folder structure**

```
prisma/
  schema.prisma
  migrations/
prisma.config.ts
src/
  modules/
    auth/  venues/  events/  holds/  queue/
    bookings/  payments/  notifications/
  shared/
    db/  redis/  errors/  rate-limit/  config/
  app.ts
  server.ts
  worker.ts
tests/
  integration/  load/
```

Each module has `routes.ts`, `service.ts`, `repository.ts` and `schema.ts`. Modules call each other only through services.

## 5. Database schema

Money is stored as integer cents. Times are `timestamptz`.

**Pin Prisma to version 7** (`npm i -D prisma@7` and `npm i @prisma/client@7 @prisma/adapter-pg@7`). Prisma 8 came out on 22 December 2026, and its CLI does not read `schema.prisma` ([release status](https://www.prisma.io/docs/orm/release-status)). The database URL for the CLI goes in `prisma.config.ts`.

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}
datasource db {
  provider = "postgresql"
}

enum Role { customer organizer }
enum EventStatus { draft published cancelled }
enum SeatStatus { available reserved sold }
enum BookingStatus { pending confirmed expired cancelled }
enum PaymentStatus { processing succeeded failed refund_pending refunded }

model User {
  id              String           @id @default(uuid()) @db.Uuid
  email           String           @unique
  passwordHash    String           @map("password_hash")
  role            Role             @default(customer)
  createdAt       DateTime         @default(now()) @map("created_at") @db.Timestamptz
  refreshTokens   RefreshToken[]
  venues          Venue[]
  bookings        Booking[]
  idempotencyKeys IdempotencyKey[]
  @@map("users")
}

model RefreshToken {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @map("user_id") @db.Uuid
  tokenHash String    @unique @map("token_hash")
  expiresAt DateTime  @map("expires_at") @db.Timestamptz
  revokedAt DateTime? @map("revoked_at") @db.Timestamptz
  user      User      @relation(fields: [userId], references: [id])
  @@map("refresh_tokens")
}

model Venue {
  id          String  @id @default(uuid()) @db.Uuid
  organizerId String  @map("organizer_id") @db.Uuid
  name        String
  city        String
  organizer   User    @relation(fields: [organizerId], references: [id])
  seats       Seat[]
  events      Event[]
  @@map("venues")
}

model Seat {
  id         String      @id @default(uuid()) @db.Uuid
  venueId    String      @map("venue_id") @db.Uuid
  section    String
  rowLabel   String      @map("row_label")
  seatNumber Int         @map("seat_number")
  category   String
  venue      Venue       @relation(fields: [venueId], references: [id])
  eventSeats EventSeat[]
  @@unique([venueId, section, rowLabel, seatNumber])
  @@map("seats")
}

model Event {
  id           String      @id @default(uuid()) @db.Uuid
  venueId      String      @map("venue_id") @db.Uuid
  title        String
  startsAt     DateTime    @map("starts_at") @db.Timestamptz
  status       EventStatus @default(draft)
  queueEnabled Boolean     @default(false) @map("queue_enabled")
  venue        Venue       @relation(fields: [venueId], references: [id])
  seats        EventSeat[]
  bookings     Booking[]
  @@index([status, startsAt])
  @@map("events")
}

model Booking {
  id         String        @id @default(uuid()) @db.Uuid
  userId     String        @map("user_id") @db.Uuid
  eventId    String        @map("event_id") @db.Uuid
  status     BookingStatus @default(pending)
  totalCents Int           @map("total_cents")
  expiresAt  DateTime      @map("expires_at") @db.Timestamptz
  createdAt  DateTime      @default(now()) @map("created_at") @db.Timestamptz
  user       User          @relation(fields: [userId], references: [id])
  event      Event         @relation(fields: [eventId], references: [id])
  eventSeats EventSeat[]
  items      BookingSeat[]
  payments   Payment[]
  @@index([userId, createdAt(sort: Desc)])
  @@index([status, expiresAt])
  @@map("bookings")
}

model EventSeat {
  id         String        @id @default(uuid()) @db.Uuid
  eventId    String        @map("event_id") @db.Uuid
  seatId     String        @map("seat_id") @db.Uuid
  priceCents Int           @map("price_cents")
  status     SeatStatus    @default(available)
  bookingId  String?       @map("booking_id") @db.Uuid
  event      Event         @relation(fields: [eventId], references: [id])
  seat       Seat          @relation(fields: [seatId], references: [id])
  booking    Booking?      @relation(fields: [bookingId], references: [id])
  history    BookingSeat[]
  @@unique([eventId, seatId])
  @@map("event_seats")
}

model BookingSeat {
  bookingId   String    @map("booking_id") @db.Uuid
  eventSeatId String    @map("event_seat_id") @db.Uuid
  priceCents  Int       @map("price_cents")
  releasedAt  DateTime? @map("released_at") @db.Timestamptz
  booking     Booking   @relation(fields: [bookingId], references: [id])
  eventSeat   EventSeat @relation(fields: [eventSeatId], references: [id])
  @@id([bookingId, eventSeatId])
  @@map("booking_seats")
}

model Payment {
  id          String        @id @default(uuid()) @db.Uuid
  bookingId   String        @map("booking_id") @db.Uuid
  providerRef String        @unique @map("provider_ref")
  amountCents Int           @map("amount_cents")
  status      PaymentStatus @default(processing)
  booking     Booking       @relation(fields: [bookingId], references: [id])
  @@map("payments")
}

model IdempotencyKey {
  userId      String   @map("user_id") @db.Uuid
  key         String
  requestHash String   @map("request_hash")
  statusCode  Int?     @map("status_code")
  response    Json?
  createdAt   DateTime @default(now()) @map("created_at") @db.Timestamptz
  user        User     @relation(fields: [userId], references: [id])
  @@id([userId, key])
  @@map("idempotency_keys")
}

model WebhookEvent {
  providerEventId String   @id @map("provider_event_id")
  receivedAt      DateTime @default(now()) @map("received_at") @db.Timestamptz
  @@map("webhook_events")
}

model Outbox {
  id          BigInt    @id @default(autoincrement())
  type        String
  payload     Json
  processedAt DateTime? @map("processed_at") @db.Timestamptz
  @@map("outbox")
}
```

Some constraints are added by hand. Run `npx prisma migrate dev --create-only`, add this SQL to the migration, then apply it:

```sql
-- last line of defence against double booking
CREATE UNIQUE INDEX one_active_booking_per_seat
  ON booking_seats (event_seat_id) WHERE released_at IS NULL;

ALTER TABLE event_seats ADD CHECK (price_cents >= 0);
ALTER TABLE bookings ADD CHECK (total_cents >= 0);
```

Run `npx prisma generate` after every schema change.

## 6. API

Base path `/api/v1`. Auth uses `Authorization: Bearer <token>`.

| Method and path | Who | Purpose | Owner |
| --- | --- | --- | --- |
| POST /auth/register, /auth/login | Guest | Account and tokens | A |
| POST /auth/refresh, /auth/logout | Customer | Rotate or revoke | A |
| POST /venues, /venues/:id/seats | Organizer | Venue and seats | A |
| POST /events | Organizer | Create draft | A |
| POST /events/:id/publish | Organizer | Set prices, create inventory | A |
| GET /events, /events/:id | Guest | List (cursor pagination) and detail | A |
| GET /events/:id/seats | Guest | Seat map with live status | A |
| POST /events/:id/queue | Customer | Join queue | A |
| GET /events/:id/queue/me | Customer | Position or admission | A |
| POST /events/:id/holds | Customer | Hold seats | A |
| DELETE /holds/:id | Customer | Release hold | A |
| POST /bookings | Customer | Create from hold | B |
| GET /bookings, /bookings/:id | Customer | History and detail | B |
| POST /bookings/:id/pay | Customer | Start payment | B |
| POST /bookings/:id/cancel | Customer | Cancel and release | B |
| POST /webhooks/payments | Provider | Payment result | B |
| GET /organizer/events/:id/sales | Organizer | Sales summary | B |

**Examples**

```
POST /api/v1/events/{eventId}/holds
{ "seatIds": ["es_1", "es_2"] }

201 { "holdId": "h_abc", "expiresAt": "2027-01-10T10:05:00Z" }
409 { "error": { "code": "SEAT_UNAVAILABLE", "message": "..." } }

POST /api/v1/bookings
Idempotency-Key: 6f1c...
{ "holdId": "h_abc" }

201 { "id": "b_123", "status": "pending", "totalCents": 5000 }
```

The seat IDs in requests are `event_seats.id` values, shortened here.

**Error codes:** `VALIDATION_ERROR` 400, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `SEAT_UNAVAILABLE` 409, `HOLD_EXPIRED` 410, `IDEMPOTENCY_MISMATCH` 422, `RATE_LIMITED` 429.

### OpenAPI

The spec is generated from the same Zod schemas that validate requests, so docs and code stay in step. Install `@fastify/swagger`, `@fastify/swagger-ui` and `fastify-type-provider-zod`, and register them before the routes.

```ts
app.setValidatorCompiler(validatorCompiler);
app.setSerializerCompiler(serializerCompiler);

await app.register(swagger, {
  openapi: {
    info: { title: 'Ticket Booking API', version: '1.0.0' },
    components: { securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    } },
  },
  transform: jsonSchemaTransform,
});
await app.register(swaggerUi, { routePrefix: '/docs' });

app.withTypeProvider<ZodTypeProvider>().post('/api/v1/bookings', {
  schema: {
    tags: ['bookings'],
    security: [{ bearerAuth: [] }],
    headers: z.object({ 'idempotency-key': z.uuid() }),
    body: z.object({ holdId: z.string() }),
    response: { 201: BookingSchema, 409: ErrorSchema, 410: ErrorSchema },
  },
}, createBookingHandler);
```

- Every route declares tags, security, request and response schemas, including errors.
- Swagger UI is served at `/docs` and the raw spec at `/docs/json`.
- A script writes `openapi.json` to the repo. CI fails if it is out of date.
- In week 1, agree on the schemas first so each developer knows the other’s contract.

## 7. Redis design

| Key | Type | TTL | Purpose |
| --- | --- | --- | --- |
| hold:seat:{eventSeatId} | string (holdId) | 300 s | Who holds this seat |
| hold:meta:{holdId} | string (JSON) | 300 s | User, event, seats |
| hold:user:{eventId}:{userId} | string (holdId) | 300 s | One hold per user |
| queue:{eventId} | sorted set | none | Waiting users in order |
| queue:seq:{eventId} | counter | none | Arrival number |
| admit:{eventId}:{userId} | string | 600 s | Permission to hold seats |
| rl:{route}:{id} | hash | auto | Token bucket |

**All-or-nothing hold script**

```lua
-- KEYS[1]=user key, KEYS[2]=meta key, KEYS[3..]=seat keys
-- ARGV[1]=holdId, ARGV[2]=ttl seconds, ARGV[3]=meta JSON
if redis.call('EXISTS', KEYS[1]) == 1 then return -1 end
for i = 3, #KEYS do
  if redis.call('EXISTS', KEYS[i]) == 1 then return 0 end
end
for i = 3, #KEYS do
  redis.call('SET', KEYS[i], ARGV[1], 'EX', ARGV[2])
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
redis.call('SET', KEYS[2], ARGV[3], 'EX', ARGV[2])
return 1
```

Before running it, check in PostgreSQL that the seats belong to the event and are `available`. Releasing a hold also uses a script, which deletes a seat key only if its value still equals your holdId.

The seat map reads statuses from PostgreSQL, then uses `MGET` on the seat keys and shows matches as `held`.

**Waiting queue**

1. Joining runs `INCR queue:seq` then `ZADD queue NX` with that number, so rejoining keeps your place.
2. A worker admits a batch (for example 50 users every 10 seconds) with one Lua script that pops them and sets their admit keys.
3. Holds on a queue-enabled event require an admit key.
4. The client polls its position using `ZRANK`.

## 8. Rate limiting

Write a token bucket yourselves as a Fastify hook. Each bucket has a capacity (burst) and a refill rate.

```lua
-- KEYS[1]=bucket, ARGV[1]=capacity, ARGV[2]=tokens per second
local cap, rate = tonumber(ARGV[1]), tonumber(ARGV[2])
local t = redis.call('TIME')
local now = tonumber(t[1]) + tonumber(t[2]) / 1000000
local d = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(d[1]) or cap
local ts = tonumber(d[2]) or now
tokens = math.min(cap, tokens + (now - ts) * rate)
local ok = 0
if tokens >= 1 then tokens = tokens - 1; ok = 1 end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('EXPIRE', KEYS[1], math.ceil(cap / rate) + 1)
return { ok, math.floor(tokens) }
```

| Route | Key | Burst | Refill | If Redis is down |
| --- | --- | --- | --- | --- |
| Login, register | IP | 5 | 5 per minute | Block |
| Create hold | user | 5 | 10 per minute | Block |
| Create booking, pay | user | 3 | 6 per minute | Block |
| Queue position | user | 10 | 1 per second | Allow |
| Public reads | IP | 60 | 10 per second | Allow |

Return `429` with a `Retry-After` header. Exclude the webhook route and protect it with its signature instead.

## 9. Core flows

### Create a booking

The request must carry an `Idempotency-Key`. Read the hold from Redis and check it belongs to this user, then run one transaction:

Prisma has no built-in `FOR UPDATE`, so lock with `$queryRaw` inside an interactive transaction:

```ts
await prisma.$transaction(async (tx) => {
  // a concurrent duplicate waits here until the first commits
  const { count } = await tx.idempotencyKey.createMany({
    data: [{ userId, key, requestHash }],
    skipDuplicates: true,
  });
  if (count === 0) return savedResponse(tx, userId, key, requestHash);

  const seats = await tx.$queryRaw<LockedSeat[]>`
    SELECT id, status, price_cents FROM event_seats
    WHERE id = ANY(${seatIds}::uuid[])
    ORDER BY id FOR UPDATE`;
  if (seats.length !== seatIds.length ||
      seats.some((s) => s.status !== 'available')) {
    throw new SeatUnavailableError(); // rolls everything back
  }

  const booking = await tx.booking.create({ data: {
    userId, eventId,
    totalCents: seats.reduce((sum, s) => sum + s.price_cents, 0),
    expiresAt: new Date(Date.now() + 10 * 60_000),
    items: { create: seats.map((s) => (
      { eventSeatId: s.id, priceCents: s.price_cents })) },
  } });
  await tx.eventSeat.updateMany({
    where: { id: { in: seatIds } },
    data: { status: 'reserved', bookingId: booking.id },
  });
  const response = toBookingResponse(booking);
  await tx.idempotencyKey.update({
    where: { userId_key: { userId, key } },
    data: { statusCode: 201, response },
  });
  return response;
});
```

After commit, release the Redis hold. `ORDER BY id` makes every transaction lock seats in the same order, which avoids deadlocks between bookings.

Look up the idempotency key before reading the hold too, so a retry after success returns the saved response instead of `HOLD_EXPIRED`.

### Pay and handle the webhook

1. `POST /bookings/:id/pay` also takes an idempotency key, creates a `processing` payment and calls the mock provider.
2. The provider sends a webhook signed with HMAC over the timestamp and raw body. Reject bad signatures and old timestamps.
3. In one transaction, insert the event ID into `webhook_events` (stop if it already exists), then lock the booking `FOR UPDATE`.
4. Success on a pending booking: mark the booking confirmed, seats sold, payment succeeded, and add an outbox row.
5. Success on an expired or cancelled booking: mark the payment `refund_pending`.
6. Failure: mark the payment failed. The user can retry until the booking expires.

### Expire or cancel

Every 30 seconds the worker selects overdue pending bookings with `FOR UPDATE SKIP LOCKED`. For each it sets the booking to expired, sets `released_at` and returns the seats to `available` with `booking_id` cleared. Cancelling does the same. Always lock the booking first, then its seats.

### Email

The worker reads unprocessed outbox rows, adds a BullMQ job with retries and marks the row processed. This way a crash after payment cannot lose the email. It can send one twice, so record sent emails or accept that and document it.

## 10. Work split

| Developer A: events and inventory | Developer B: booking and payment |
| --- | --- |
| Auth and roles | Bookings and state changes |
| Venues, seats, events | Idempotency |
| Seat map | Mock provider and webhooks |
| Holds and Lua scripts | Expiry worker |
| Waiting queue | Outbox and email |
| Rate limiter | Sales summary |

**Together:** schema, API contract, project setup, Docker, CI, load tests and README.

**Agree on this interface in week 1** so B can work against a fake while A builds holds:

```ts
interface HoldService {
  getHold(holdId: string): Promise<{
    holdId: string; userId: string; eventId: string;
    eventSeatIds: string[]; expiresAt: Date;
  } | null>;
  releaseHold(holdId: string): Promise<void>;
}
```

Swap one task each (for example, B writes the queue admission job) so you both touch Redis and transactions.

## 11. Timeline

Assumes about 10 hours per person per week.

| Week | A | B | Done when |
| --- | --- | --- | --- |
| 1 | Setup, Docker, auth | Schema, migrations, CI | Login works and CI is green |
| 2 | Venues, events, publish | Booking service with fake holds | Inventory is created |
| 3 | Holds, seat map | Booking transaction, idempotency | Hold to booking works |
| 4 | Rate limiter | Payments, webhook, expiry | Full purchase works |
| 5 | Waiting queue | Email, sales, cancel | All features done |
| 6 | Load tests, deploy | Tests, docs, README | Live demo is public |

## 12. Testing

Run integration tests against real Postgres and Redis. These are the ones that matter:

- [ ] 100 parallel holds on one seat: exactly one succeeds.
- [ ] 50 parallel booking requests for one seat with Redis holds bypassed: PostgreSQL still allows only one.
- [ ] The same idempotency key sent 10 times at once creates one booking.
- [ ] The same webhook delivered twice changes state once.
- [ ] Payment arriving after expiry leads to a refund, not a sold seat.
- [ ] An expired hold frees its seats.
- [ ] The rate limiter blocks after the burst and recovers after refill.
- [ ] A customer cannot read or pay another customer’s booking.

**Load test with k6:** 500 virtual users competing for 100 seats. Report requests per second, p95 latency, error rate and the number of double bookings, which must be zero. Rate limits are per user and IP, so use many test users and raise IP limits for the test.

```sql
-- should return no rows
SELECT event_seat_id FROM booking_seats
WHERE released_at IS NULL
GROUP BY event_seat_id HAVING count(*) > 1;
```

## 13. Setup and deployment

```yaml
services:
  postgres:
    image: postgres:17
    environment: { POSTGRES_PASSWORD: dev, POSTGRES_DB: tickets }
    ports: ["5432:5432"]
  redis:
    image: redis:7
    ports: ["6379:6379"]
  mailpit:
    image: axllent/mailpit
    ports: ["8025:8025", "1025:1025"]
```

**Environment variables:** `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `WEBHOOK_SECRET`, `SMTP_URL`, `PORT`. Commit `.env.example`, never `.env`. Validate them with Zod at startup.

**CI on every pull request:** lint, prisma generate, type check, prisma migrate deploy, test, OpenAPI check.

**Deploy:** containerize the API and worker, and use a host with managed Postgres and Redis. Check current free-tier limits before choosing. Set Redis to `noeviction` so holds and jobs are not silently dropped.

## 14. Team workflow

- `main` is protected and always deployable.
- One branch per task, such as `feat/seat-holds`.
- Every pull request is small and reviewed by the other person.
- Use GitHub Issues with a simple To do, Doing, Done board.
- Commit messages follow `feat:`, `fix:`, `test:`, `docs:`.
- Hold a 30-minute sync twice a week.
- Only one person edits a migration at a time.

## 15. Portfolio and interviews

**README checklist**

- [ ] One-line pitch and live link
- [ ] Architecture diagram
- [ ] How double booking is prevented
- [ ] Load test results
- [ ] Setup in three commands or fewer
- [ ] API docs link
- [ ] Trade-offs and what you would change
- [ ] Who built what

**Questions to practise**

- Why hold seats in Redis if PostgreSQL also locks them?
- What happens if Redis crashes mid-sale?
- Why pessimistic locks rather than a version column?
- What makes an endpoint idempotent?
- Why use an outbox instead of sending email in the request?
- Why a token bucket rather than a fixed window?

**Stretch goals after version 1:** live seat updates over WebSockets or SSE, QR code tickets, a small React seat picker, metrics with Prometheus and Grafana, a real payment provider’s test mode.
