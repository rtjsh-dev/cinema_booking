# TicketReel: cinema booking

A booking site for a small chain of cinemas. People pick a film and a time, choose seats on a live map
of the hall, pay and get a ticket with a QR code.

Three rules hold even when many people want the same seats at once:

- A seat is never sold twice.
- A retried request never books or charges twice.
- Seats that are held or booked but not paid for free themselves.

**Built with** TypeScript, Fastify, Prisma, PostgreSQL and Redis in `backend`, and React with Vite in `frontend`.

## The cinema halls

There are three demo cinemas with seven halls and 732 seats. The site and the code call a hall a *screen*.

| Cinema | Address | Halls | Seats |
| --- | --- | --- | --- |
| TicketReel Harbourside | 4 Quay Street | Screen 1, Screen 2, Screen 3 | 316 |
| TicketReel Old Town | 118 Mercer Lane | Screen 2, Screen 3 | 154 |
| TicketReel Northgate | Northgate Centre, level 3 | Screen 1, Screen 2 | 262 |

A hall with the same name has the same layout in every cinema:

| Hall | Format | Rows | Standard seats | Premium seats | Total |
| --- | --- | --- | --- | --- | --- |
| Screen 1 | Laser | A to J | 130 | 32 (rows I and J) | 162 |
| Screen 2 | 2D | A to H | 76 | 24 (rows G and H) | 100 |
| Screen 3 | 2D | A to F | 46 | 8 (row F) | 54 |

### Layout

Row A is at the front. Two straight aisles split each hall into a left, middle and right block, and a gap
separates the premium rows, which are recliners, at the back. Seats are numbered from left to right, so `C4` is the fourth seat
in the third row. This is Screen 3:

```
              SCREEN

A       o o   o o o o   o o
B       o o   o o o o   o o
C     o o o   o o o o   o o o
D     o o o   o o o o   o o o
E     o o o   o o o o   o o o

F       P P   P P P P   P P

o = standard   P = premium
```

### Prices

The demo schedule uses these prices. An admin sets both prices for each new showing.

| Showing starts | Standard | Premium |
| --- | --- | --- |
| Before 17:00 | 9.00 | 14.00 |
| From 17:00 | 12.00 | 18.00 |

### Showings

- A hall shows one film at a time. The database itself refuses overlapping showings.
- A hall stays occupied for the length of the film plus 30 minutes for trailers and cleaning.
- Times are local to the cinema.
- A showing that has bookings cannot be removed.

### Changing the halls

Halls are defined in `backend/src/scripts/seed-data.ts`. Each has a name, a format, the number of seats in
each row, the width of the middle block and the number of premium rows. The seed only creates halls that do
not exist yet, so editing one that is already in the database has no effect.

## Real films

With a free token, the films come from [TMDB](https://www.themoviedb.org) (The Movie Database): what is in cinemas
now and what opens next, with posters, cast, age ratings and running times. Without one, the site shows eight made-up demo films.

1. Create an account at TMDB and ask for an API key at https://www.themoviedb.org/settings/api.
2. Copy the API key or the longer read access token, either works, into `TMDB_TOKEN` in `backend/.env`.
3. Set `TMDB_REGION` to your country, such as `US`, `GB` or `IN`. It decides the films and the age ratings.
4. In `backend`, run `npm run db:seed`. Real films replace the demo films, except in showings that someone booked.
   Then restart `npm run dev`.

From then on:

- The worker asks TMDB for changes every hour. If TMDB is down, the site keeps the films it has.
- Up to 12 films are showing and 8 are coming soon. Films without a poster, a picture, a description or a running time are left out.
- With `AUTO_SCHEDULE=true` the worker also plans showings for days that have none, up to a week ahead. Turn it off to plan by hand.
- A film that leaves cinemas stays until its last planned showing.
- Each film's colours are picked from its poster.
- The worker also downloads every poster and picture, about 11 MB, into `backend/.cache/pictures` (`PICTURES_DIR`). Visitors
  get them from there and never wait for TMDB. The first time takes about a minute on a slow line. Until then, a picture that is
  missing is fetched when someone asks for it. Copies are renewed after five months.

Only the films are real. The cinemas, showings and prices are still ours, because TMDB does not have those.

TMDB is free for **non-commercial** use, and selling real tickets needs its written permission. It also requires its logo
and notice, which the footer shows, and forbids keeping its data for more than six months without refreshing it, which the worker does.

## How booking works

1. **Choose.** Pick a group of 1 to 6 and click the map, or let the site find the best seats together. Anyone
   can look at the map. Seats that others take or hold change on it live.
2. **Hold.** After logging in, the seats are yours for 5 minutes. You get all of them or none.
3. **Book and pay.** Booking replaces the hold and gives 10 minutes to pay. A declined payment can be retried in that time.
4. **Ticket.** A paid booking has a QR code and an 8-character code, and a confirmation arrives by email.
5. **Cancel.** Possible until one hour before the film, with a refund.

Redis keeps the short holds and makes the map fast. PostgreSQL decides who owns a seat, so losing Redis
can lose a hold but can never sell a seat twice.

## Run it

You need Node 24 and Docker.

```bash
cd backend
cp .env.example .env
npm install && npx prisma generate
docker compose up -d --wait
npm run db:migrate && npm run db:seed
npm run dev            # API and worker on http://localhost:3000, API docs at /docs
```

```bash
cd frontend
npm install
npm run dev            # the site on http://localhost:5173
```

After restarting the computer, the database, Redis and mail containers start by themselves. Run the two `npm run dev` again.

Emails arrive at http://localhost:8025. The seed covers 8 days; run `npm run db:seed` again to add new days.

To get the schedule page, register an account, run `npm run admin:grant -- you@example.com` in
`backend`, and reload the site.

## How it differs from the original plan

The project began as a general event booking system. The [original spec](docs/original-spec.md) is kept for reference.

| Spec | Now |
| --- | --- |
| Event, venue, organizer | Showtime of a film, screen in a cinema, admin |
| `event_seats` | `showtime_seats` |
| Refresh token in the response | An `HttpOnly` cookie that scripts cannot read |
| Seat map polling | Server-sent events through Redis pub/sub |
| BullMQ | The outbox table itself, with leases and retries. One less moving part. |
| `repository.ts` in every module | Queries live in `service.ts`; Prisma already is the repository |
| Waiting queue | Not built. Cinema showings do not need it. |

Added: password reset, refunds on cancellation, and a database rule that a screen shows one film at a time.

## What keeps it fast

- **Split seat data.** The seat plan never changes during a sale, so it is cached for minutes. Only the
  short list of unavailable seats is read live, from a partial index.
- **Cached JSON is sent as text**, without parsing and serialising it again. Requests that miss the
  cache together share one database query.
- **HTTP caching.** ETags and `stale-while-revalidate` for the API, hashed files cached for a year,
  Brotli files compressed at build time.
- **Load shedding.** When the event loop falls behind, some requests get a 503 instead of all of them getting slow.
- **Failing fast.** Short timeouts for connections, queries and commands. If Redis is down, browsing continues from PostgreSQL.

`npm run build && npm run load` in `backend` measures one API process on the machine it runs on. On a
12-thread laptop, with the load generator on the same machine: 5,700 to 8,400 browsing requests per
second (p95 18 to 35 ms), then 500 people after 160 seats: all 160 sold, none twice, no server errors.

## Phones first

- **Styles.** The plain rules in `frontend/src/styles.css` are for phones. `min-width: 56rem` adds the wide layout.
- **Navigation.** The main links are a bar at the bottom of a phone. The seat page has no bar: the chosen
  seats, the price and the button are docked there instead.
- **Login.** The projector's light is a WebGL shader (`frontend/src/lib/beam.ts`). Without a graphics card the page shows
  the film's picture instead, and with reduced motion the light stands still.
- **Tickets.** The browser draws the downloadable picture itself (`frontend/src/lib/ticket-image.ts`), with the
  same QR code and film colours as the page. **My tickets** opens on the next film's code, and keeps it on top until
  that film is over. `Held.tsx` makes a ticket lean with the pointer or the phone. Share appears where the browser can share files. Print gives just the ticket.
- **Account.** Booked films are frames on a strip of film (`frontend/src/components/Filmstrip.tsx`). Logging in and out
  changes the page in a circle (`frontend/src/lib/iris.ts`), using the browser's view transitions. Browsers without them
  just change the page.
- **Home screen.** `manifest.webmanifest` and `public/icons` let people install the site. It still needs a
  connection to open, which is why the ticket can be downloaded.
- **Pictures.** Pictures from TMDB are served under the site's own address, `/tmdb`, by the API
  (`backend/src/modules/catalogue/pictures.ts`). `npm run posters` in `frontend` renders every demo poster, still and icon in the sizes the pages use.
  A still starts as a tiny, blurred version and gets sharp when the full one is there. After login, `loadAhead` in
  `frontend/src/lib/queries.ts` gets the bookings and their tiny stills, so **My tickets** and **Account** open at once.

## Deploy

Create `.env.production` in the project folder, and never commit it:

| Setting | Value |
| --- | --- |
| `POSTGRES_PASSWORD` | A long random password made of letters and digits, since it becomes part of a URL |
| `JWT_SECRET`, `WEBHOOK_SECRET` | A different value for each, from `openssl rand -hex 32` |
| `SMTP_URL`, `MAIL_FROM` | Your mail server and the sender's address |
| `PUBLIC_URL` | Where people open the site, such as `https://cinema.example` |
| `SITE_ADDRESS` | Your domain. Left out, the site is served over plain HTTP on port 80. |
| `ALLOW_MOCK_PAYMENTS` | `true` for a demo that takes no money |
| `TMDB_TOKEN`, `TMDB_REGION` | Optional: [real films](#real-films) and the country they are for |
| `AUTO_SCHEDULE` | Optional: `true` lets the worker plan the showings |

```bash
docker compose -f compose.prod.yaml --env-file .env.production up -d --build
```

This starts Caddy, two API containers, a worker, PostgreSQL and Redis, and applies migrations first. The API and the worker
share a volume with TMDB's pictures. It can be deleted at any time: the worker fills it again.
With a domain in `SITE_ADDRESS`, Caddy gets the HTTPS certificate itself. To add the cinemas, films and showings:

```bash
docker compose -f compose.prod.yaml --env-file .env.production exec -e SEED_TIMEZONE=Europe/London worker node dist/scripts/seed.js
```

Still needed before taking real money:

- **A payment provider.** Only a mock exists. Implement `PaymentProvider` in
  `backend/src/modules/payments/provider.ts`. Production refuses to start with the mock unless `ALLOW_MOCK_PAYMENTS=true`.
- **Database backups** and monitoring. `GET /ready` on the API reports whether it can work.
- **Your own cinemas.** Cinemas, screens and the demo films come from `backend/src/scripts/seed-data.ts`. Each
  demo poster needs `name.webp` and a 400 pixel wide `name-400.webp` in `frontend/public/posters`.

## Tests

| Command | Checks |
| --- | --- |
| `npm test` in `backend` | Races, idempotency, payments, accounts, live updates and films from a stand-in for TMDB, against real PostgreSQL and Redis |
| `npm run load` in `backend` | Speed, and no double bookings under load |
| `npm test` in `frontend` | How seats are picked for a group: together, never across an aisle, best view first. Also the calendar file. |
| `npm run e2e` in `frontend` | Choosing seats by mouse, keyboard and phone, keeping a ticket, page widths and button sizes on a phone, buying, declining, refunds, expiry and password reset in a browser. Needs the demo films and `RATE_LIMITS=off` in `backend/.env`. |
