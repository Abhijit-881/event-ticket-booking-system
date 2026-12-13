# TicketFlow — Event Ticket Booking System

**Discover. Book. Experience.**

TicketFlow is a full-stack ticket booking application built for the Incubyte Software Craftsperson Apprentice TDD assessment. Customers find events and manage their bookings. Administrators manage events and seat inventory.

## Live demo and test credentials

[Live application](https://incubyte-ticket-booking.vercel.app) · [API health](https://incubyte-ticket-booking-api.onrender.com/)

| Role | Live access |
| --- | --- |
| Customer | [Register](https://incubyte-ticket-booking.vercel.app/register) and use [Customer Login](https://incubyte-ticket-booking.vercel.app/login). |
| Administrator | Use [Admin Login](https://incubyte-ticket-booking.vercel.app/admin/login) with private access arranged through the assessment submitter. |

The live deployment uses a persistent database. Admin access grants permission to modify live event data. The [local demo setup](#local-demo-accounts) provides both roles in a disposable database. Render Free can take a short while to wake after inactivity.

## Screenshots

| Customer login | Explore events |
| --- | --- |
| ![Holographic customer login](docs/screenshots/login-desktop.png) | ![Event cards with booking controls](docs/screenshots/explore-events-desktop.png) |
| **My Bookings** | **Admin dashboard** |
| ![Customer booking history](docs/screenshots/my-bookings-desktop.png) | ![Administrator dashboard](docs/screenshots/admin-dashboard-desktop.png) |

The [complete desktop and mobile gallery](docs/premium-redesign.md) uses synthetic data and describes how the screenshots were captured.

## Features

| Customer | Administrator |
| --- | --- |
| Register, sign in, and manage account access. | Sign in through a separate administrator portal. |
| Browse upcoming events and filter by name, venue, category, date, or price. | Create, edit, and delete eligible events. Events with booking records retain their history. |
| Book available tickets and review the price before confirming. Cards disable booking when an event is sold out or has started. | Increase total capacity and available seats together, and review event inventory. |
| View booking history and cancel an eligible booking before the event starts. | Use a shared event editor with an IST schedule picker. |

Both portals support mobile and desktop layouts. Synchronized purchases cannot oversell an event. Cancellation restores a booking’s seats once.

## Tech stack

| Technology | Purpose | Selection |
| --- | --- | --- |
| React 19.3.1 and TypeScript 6.0.3 (web), 5.9.3 (API) | SPA and typed application code | Component reuse and contract checking |
| Tailwind CSS 4.3.5 | Responsive styling | Shared design tokens and layout utilities |
| NestJS 11.2.12 | REST API | Modules, guards, and request validation |
| PostgreSQL 17 and Prisma 6.19.0 | Persistence and migrations | Transactions, row locks, exact decimals, and typed database access |
| JWT via `@nestjs/jwt` 11.0.2 | Bearer authentication | Expiring API sessions with server-side role checks |
| Jest 30.5.2 and Supertest 7.2.1 | API unit and E2E tests | Service checks and HTTP tests against disposable PostgreSQL |
| Vitest 5.1.2 and React Testing Library 16.3.3 | Frontend tests | Vite integration and accessible, observable assertions |
| GitHub Actions | CI and deployment | Gates production on both backend and frontend checks |
| Vercel, Render, and Neon | SPA, API, and PostgreSQL hosting | SPA routing, managed Node hosting, and managed PostgreSQL |

## Setup and run

Use PowerShell, **Node.js 24.21.0**, **pnpm 10.34.5**, and **PostgreSQL 17** on loopback port **5433**. If you use Corepack to manage pnpm, run `corepack enable` once.

```powershell
git clone https://github.com/Abhijit-881/event-ticket-booking-system.git
Set-Location event-ticket-booking-system
pnpm install --frozen-lockfile
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env
psql -h 127.0.0.1 -p 5433 -U postgres -d postgres
```

On a fresh local cluster, run the following in `psql`. Choose a private database password when prompted.

```sql
CREATE ROLE ticket_app LOGIN;
\password ticket_app
CREATE DATABASE event_ticket_booking OWNER ticket_app;
CREATE DATABASE event_ticket_booking_test OWNER ticket_app;
\q
```

Configure the ignored API env file from its template. The frontend template already points to `http://localhost:3000`.

```powershell
$databasePassword = Read-Host 'Local ticket_app password' -AsSecureString
try {
  $uriPassword = [Uri]::EscapeDataString([System.Net.NetworkCredential]::new('', $databasePassword).Password)
  $jwtSecret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
  $apiEnv = (Get-Content -Raw apps/api/.env.example).Replace('USER:PASSWORD', 'ticket_app:' + $uriPassword).Replace('@localhost:5433', '@127.0.0.1:5433').Replace('JWT_SECRET=', 'JWT_SECRET=' + $jwtSecret)
  [IO.File]::WriteAllText((Join-Path (Get-Location) 'apps/api/.env'), $apiEnv, [Text.UTF8Encoding]::new($false))
} finally {
  $databasePassword.Dispose()
  Remove-Variable uriPassword,jwtSecret,apiEnv -ErrorAction SilentlyContinue
}
$env:NODE_ENV = 'development'
Remove-Item Env:DATABASE_URL,Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
pnpm --filter api exec prisma generate
pnpm --filter api exec prisma migrate deploy
pnpm dev:api
```

From the repository root in a second terminal, run `pnpm dev:web`. For environment options, existing databases, and troubleshooting, see [backend setup](docs/backend-setup.md).

### Local demo accounts

These public example passwords are for a fresh, disposable **local** database only. Run the following from a third terminal after the API starts. The bootstrap CLI creates the first admin and refuses to add another to a database that already has one.

```powershell
$env:NODE_ENV = 'development'
Remove-Item Env:DATABASE_URL,Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
@{ name = 'Reviewer Admin'; email = 'reviewer.admin@example.com'; password = 'TicketFlow-Local-Admin-42!' } |
  ConvertTo-Json -Compress | pnpm --filter api bootstrap:admin --confirm
$customer = @{ name = 'Reviewer Customer'; email = 'reviewer.customer@example.com'; password = 'TicketFlow-Local-Customer-42!' }
Invoke-RestMethod -Uri 'http://localhost:3000/api/auth/register' -Method Post -ContentType 'application/json' -Body ($customer | ConvertTo-Json -Compress) | Out-Null
```

| Local sign-in | Email | Local-only password |
| --- | --- | --- |
| [Customer Login](http://localhost:5173/login) | `reviewer.customer@example.com` | `TicketFlow-Local-Customer-42!` |
| [Admin Login](http://localhost:5173/admin/login) | `reviewer.admin@example.com` | `TicketFlow-Local-Admin-42!` |

Use separate browser profiles to compare dashboards. A fresh database starts with an empty event catalog. Create a sample event from the local Admin Dashboard to try booking.

## Running tests

The [verified release run](https://github.com/Abhijit-881/event-ticket-booking-system/actions/runs/49130477736) passed **856 tests** (190 backend unit, 305 PostgreSQL E2E, 361 frontend), lint, type checks, Prisma validation, and both builds. Backend Jest **unit coverage** measured 56.29% statements, 52.57% branches, 58.71% functions, and 56.08% lines. Frontend and E2E coverage percentages were unmeasured. See the [detailed test report](docs/submission-verification.md).

```powershell
pnpm test --runInBand
pnpm test:cov --runInBand
pnpm --filter web test --pool=threads
pnpm --filter api lint
pnpm --filter web lint
pnpm --filter api exec tsc --noEmit --incremental false
pnpm --filter web exec tsc -b --pretty false
pnpm build
```

Use a separate terminal for the guarded local test database and close it before running the development API. The test harness validates `TEST_DATABASE_URL` and the connected database before mutations.

```powershell
$env:NODE_ENV = 'test'
Remove-Item Env:DATABASE_URL,Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
pnpm --filter api exec prisma validate
pnpm --filter api exec prisma migrate deploy
pnpm test:e2e --runInBand
```

## API documentation

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | Public | Create a customer account. |
| POST | `/api/auth/login` | Public | Authenticate and return a bearer JWT. |
| GET | `/api/events` | Bearer | List upcoming events. |
| GET | `/api/events/search` | Bearer | Filter and paginate events. |
| POST | `/api/events` | ADMIN | Create an event. |
| PUT | `/api/events/:id` | ADMIN | Update an event. |
| DELETE | `/api/events/:id` | ADMIN | Delete an event without booking records. |
| POST | `/api/events/:id/add-seats` | ADMIN | Increase capacity and available seats. |
| POST | `/api/events/:id/book` | Bearer | Book a whole number of tickets. |
| GET | `/api/bookings/me` | Bearer | List the caller’s confirmed and cancelled bookings. |
| POST | `/api/bookings/:id/cancel` | Bearer, booking owner | Cancel an eligible booking and restore seats. |

[Full API reference](docs/backend-api.md) includes the versioned routes, event detail, payloads, status codes, and validation examples.

## Project structure

```text
apps/api/src/       NestJS feature modules, guards, and local admin CLI
apps/api/prisma/    PostgreSQL schema and recorded migrations
apps/api/test/      HTTP, database, and browser integration tests
apps/web/           React SPA and frontend tests
.github/workflows/  CI and gated release workflow
docs/               Setup, API reference, diagrams, test evidence, and screenshots
prompts/            AI conversation archive and verification status
```

## TDD approach

**RED** captures a missing behavior. **GREEN** supplies the smallest working change. **REFACTOR** improves the code while keeping the behavior tests passing.

- **Atomic booking:** [RED](https://github.com/Abhijit-881/event-ticket-booking-system/commit/ca2fc96) exercised inventory and last-seat contention. [GREEN](https://github.com/Abhijit-881/event-ticket-booking-system/commit/6a19433) made purchase and seat deduction transactional.
- **Mobile navigation:** [RED](https://github.com/Abhijit-881/event-ticket-booking-system/commit/28d5c0a), [GREEN](https://github.com/Abhijit-881/event-ticket-booking-system/commit/01c1d29), and [REFACTOR](https://github.com/Abhijit-881/event-ticket-booking-system/commit/5c6796d) trace the behavior and the later focus-management cleanup.
- **Booking from cards:** [RED](https://github.com/Abhijit-881/event-ticket-booking-system/commit/8b81a04) captured missing card behavior. [GREEN](https://github.com/Abhijit-881/event-ticket-booking-system/commit/47a64ee) connected Book to the existing ticket form.

Some early changes included tests and implementation in one commit. The [TDD history](docs/tdd-history.md) distinguishes those changes and passing regressions from failing-first commits.

## Design decisions and trade-offs

- **Backend and data.** NestJS keeps authentication, events, and bookings in feature modules. PostgreSQL enforces foreign keys and uniqueness. Purchases lock the event row before checking inventory and write both the booking and seat deduction in one transaction. Cancellation locks the same event row and atomically changes booking status and restores inventory. Price snapshots and totals use exact decimals.
- **Trust and time.** The API validates input, derives booking ownership from the authenticated identity, and checks the current role for protected operations. Registration assigns `USER`. Event timestamps carry an explicit offset and serialize to UTC. The schedule editor and cards show IST. Booking and cancellation eligibility compare the stored instant with server time.
- **Delivery.** GitHub Actions gates production on both test jobs, then requests deployment of the checked commit to Render and Vercel. Neon hosts PostgreSQL. Production migrations run as a separate operator action. [Deployment guide](docs/ci.md) · [Backend architecture](docs/backend-architecture.md) · [Frontend architecture](docs/frontend-architecture.md)

## My AI Usage

| Tool | Contribution |
| --- | --- |
| ChatGPT | Helped analyze requirements, plan the architecture and TDD stages, reason through defects, and plan the migration and deployment. |
| Codex | Implemented and refactored application code, wrote and ran tests, diagnosed local and hosted failures, handled authorized Git operations, and prepared deployment automation and documentation. Codex-assisted ImageGen produced category artwork. |
| Claude | Supplied the holographic login UI design handoff. Codex integrated it with the existing authentication and accessibility behavior. |

The assessment author set scope, approved staged work, reviewed the interface, and confirmed hosting settings and release status. AI sped up planning and repetitive verification. The Vercel project-root mismatch showed why configuration suggestions needed a real gated deployment check. The assessment author should confirm this reflection against their own experience before submission.

[Original AI conversation records and access gaps](prompts/README.md) · [Co-author and TDD evidence](docs/tdd-history.md). Later commits attribute Codex and ChatGPT separately. Earlier trailer formats vary in the preserved history.

## Assumptions and known limitations

- Free-tier cold starts can delay the first API response. Rate limits are process-local and keyed to the direct socket peer, so clients behind a shared proxy can share a budget. Distributed throttling and production monitoring are potential follow-ups.
- The access JWT is stored in tab-scoped `sessionStorage` and revalidated on reload. Same-origin scripts can read it. Logout clears the local session, while a copied token remains usable until expiry.
- If a booking response is lost, check My Bookings before retrying. The frontend prevents duplicate submissions within the active flow. A server-side idempotency key would cover retries across sessions.
- The reported coverage measures backend unit tests. The [submission checklist](docs/submission-verification.md#submission-checklist) records remaining assessment evidence.
