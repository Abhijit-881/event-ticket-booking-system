# TicketFlow — Event Ticket Booking System

[![CI](https://github.com/Abhijit-881/event-ticket-booking-system/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Abhijit-881/event-ticket-booking-system/actions/workflows/ci.yml)

**Discover. Book. Experience.**

TicketFlow is a full-stack ticket booking application built for Incubyte’s Event Ticket Booking System TDD kata. Customers discover events and manage their tickets. Administrators manage events and inventory.

[Live application](https://incubyte-ticket-booking.vercel.app) · [API health](https://incubyte-ticket-booking-api.onrender.com/) · [Public repository](https://github.com/Abhijit-881/event-ticket-booking-system) · [Final verification](docs/submission-verification.md)

## Features

| Customer portal | Administrator portal |
| --- | --- |
| Register and sign in. Open the dashboard or resume an approved deep link. | Sign in at `/admin/login` and open the Admin Dashboard. Public registration assigns only the customer role. |
| Browse upcoming events, search by name, venue, category, date and price, and open event details. | Create, edit, and delete eligible events. Events referenced by bookings retain their history. |
| Choose **Book** on an event card to open ticket selection, review the total, and reserve seats. The card disables booking when the event sells out or starts. | Increase capacity and available seats together. The shared event editor shows schedules in IST and sends UTC instants to the API. |
| View confirmed or cancelled bookings, cancel an eligible booking before its event starts, and view the account profile. | Inspect inventory and account information. Administrative writes require the backend’s `ADMIN` role. |

## Architecture and repository

React 19, TypeScript, Vite, React Router, and Tailwind CSS v4 provide the SPA. A shared Fetch client talks to the NestJS 11 API using JSON and bearer JWTs. The API uses Prisma 6.19 and PostgreSQL 17. PostgreSQL row locks and transactions keep seat inventory and booking changes consistent. Stored price snapshots and totals use database decimals.

| Path | Contents |
| --- | --- |
| `apps/web/` | SPA, authentication, customer and admin pages, Vitest and React Testing Library |
| `apps/api/src/` | REST API, role guards, event and booking services, local admin CLI, Jest unit tests |
| `apps/api/prisma/` | PostgreSQL schema and three committed migrations |
| `apps/api/test/` | Supertest E2E tests, guarded PostgreSQL fixtures and real Chrome suites |
| `.github/workflows/ci.yml` | Backend, frontend, required CI gate, and production deployment |
| `docs/` | Setup, API reference, test reports, architecture, and screenshots |
| `prompts/` | AI conversation archive index and verification notes |

[Backend and database architecture](docs/backend-architecture.md) · [Frontend architecture](docs/frontend-architecture.md)

## Run locally

### 1. Install prerequisites and prepare PostgreSQL

Use **Node.js 24.21.0**, **pnpm 10.34.5**, **PostgreSQL 17** listening locally on **port 5433**, and PowerShell. Enable the pinned pnpm through Corepack if needed. Run the commands from the repository root.

```powershell
corepack enable
pnpm install --frozen-lockfile
if (!(Test-Path apps/api/.env)) { Copy-Item apps/api/.env.example apps/api/.env }
if (!(Test-Path apps/web/.env)) { Copy-Item apps/web/.env.example apps/web/.env }
```

On a fresh local PostgreSQL install, connect to the `postgres` maintenance database as a local administrator and create the application role and databases. Use an existing equivalent role or database if already configured.

```powershell
psql -h 127.0.0.1 -p 5433 -U postgres -d postgres
```

```sql
CREATE ROLE ticket_app LOGIN;
\password ticket_app
CREATE DATABASE event_ticket_booking OWNER ticket_app;
CREATE DATABASE event_ticket_booking_test OWNER ticket_app;
```

### 2. Configure the API and frontend

Edit the ignored `apps/api/.env`. Replace the URL password placeholder with your local role password, percent-encoding reserved URL characters. Replace the JWT placeholder with a freshly generated secret of at least 32 bytes. Keep these values private.

```dotenv
DATABASE_URL="postgresql://ticket_app:REPLACE_WITH_LOCAL_PASSWORD@127.0.0.1:5433/event_ticket_booking?schema=public"
TEST_DATABASE_URL="postgresql://ticket_app:REPLACE_WITH_LOCAL_PASSWORD@127.0.0.1:5433/event_ticket_booking_test?schema=public"
JWT_SECRET=REPLACE_WITH_FRESH_32_BYTE_OR_LONGER_SECRET
JWT_EXPIRES_IN_SECONDS=900
CORS_ALLOWED_ORIGINS=http://localhost:5173
CORS_ALLOW_CREDENTIALS=false
```

Set `VITE_API_BASE_URL=http://localhost:3000` in `apps/web/.env`. Vite embeds this public origin at build time. Use an exact origin with no API path.

### 3. Apply migrations and start both apps

In a development shell, keep `NODE_ENV` unset or set it to `development`. Verify that `DATABASE_URL` points to the local development database before applying the migrations.

```powershell
pnpm --filter api exec prisma generate
pnpm --filter api exec prisma migrate deploy
pnpm dev:api
```

In a second shell:

```powershell
pnpm dev:web
```

Open [Customer Login](http://localhost:5173/login), [Registration](http://localhost:5173/register), or [Admin Login](http://localhost:5173/admin/login). A healthy local API serves `GET /` at [http://localhost:3000/](http://localhost:3000/). [Detailed setup and troubleshooting](docs/backend-setup.md)

### 4. Create the first local administrator

In a development shell, run the existing CLI against the migrated local database. It verifies the connected loopback database, refuses to create a second administrator, and reads credentials from stdin. Choose an unused email and a password of at least eight characters and at most 72 UTF-8 bytes.

```powershell
$adminName = Read-Host 'Administrator name'
$adminEmail = Read-Host 'Unused administrator email'
$adminPassword = Read-Host 'New administrator password' -AsSecureString
try {
  @{
    name = $adminName
    email = $adminEmail
    password = [System.Net.NetworkCredential]::new('', $adminPassword).Password
  } | ConvertTo-Json -Compress | pnpm --filter api bootstrap:admin --confirm
} finally {
  $adminPassword.Dispose()
}
```

Sign in at `/admin/login`. To compare the two portals, use separate browser profiles or a regular window and a private window. The CLI is limited to local development and explicitly guarded test schemas. Production administrator access is provisioned separately by an authorized operator.

## API reference

| Area | Main endpoints |
| --- | --- |
| Authentication | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/v1/auth/me` |
| Discovery | `GET /api/events`, `GET /api/events/search`, public detail at `GET /api/v1/events/:id` |
| Bookings | `POST /api/events/:id/book`, `GET /api/bookings/me`, `POST /api/bookings/:id/cancel` |
| Administration | `POST /api/events`, `PUT /api/events/:id`, `DELETE /api/events/:id`, `POST /api/events/:id/add-seats`, `GET /api/v1/admin/me` |

Use the [complete API reference](docs/backend-api.md) for versioned aliases, bearer roles, example payloads, pagination and expected errors.

## Screenshots

Captured from the running application with synthetic data. The login, booking, and administrator screens use the guarded local integration database. The updated dashboard and Explore Events captures use a loopback mock API to show available and sold-out cards together.

| Customer sign-in | Admin dashboard |
| --- | --- |
| [![Holographic customer sign-in](docs/screenshots/login-desktop.png)](docs/screenshots/login-desktop.png) | [![Admin dashboard](docs/screenshots/admin-dashboard-desktop.png)](docs/screenshots/admin-dashboard-desktop.png) |

The [desktop and mobile gallery](docs/premium-redesign.md) includes registration, both dashboards, Explore Events, ticket selection, My Bookings, account profiles, admin login, event creation and editing, Manage Events, and Manage Seats.

## Testing and TDD

The branding release passed **852 automated tests** in hosted CI. The subsequent event-card change passed all **361 frontend tests**, including four new booking regressions. See the [final test report](docs/submission-verification.md) for the test counts by run, measured coverage, and production verification.

Prepare the separate local test database before running E2E. In a new shell, set `NODE_ENV=test` so Prisma and the test harness use the guarded `TEST_DATABASE_URL`. Close that shell before restarting the development API.

```powershell
$env:NODE_ENV = 'test'
pnpm --filter api exec prisma migrate deploy
pnpm --filter api exec prisma validate
pnpm test:e2e --runInBand
```

Run unit, coverage, and frontend checks from a regular shell:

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

The [integration test plan](docs/integration-test-plan.md) describes the dedicated Chrome and PostgreSQL setup. The [TDD history](docs/tdd-history.md) links representative RED, GREEN, and REFACTOR commits and identifies test-only regressions that passed when added.

## Deployment, security, and limitations

- GitHub Actions runs backend and frontend checks on pushes and pull requests. A successful **CI required** check gates production deployment from `main`. Render runs the API using Neon PostgreSQL, and Vercel serves the compiled SPA with deep-link support. GitHub deploys the tested SHA to both providers. Production migrations run separately. [CI/CD and deployment configuration](docs/ci.md)
- Registration assigns `USER`, passwords are hashed with bcrypt, and the server checks the current database role on protected requests. CORS allows only configured origins. Authorization remains enforced by the API.
- The frontend stores only the access JWT in tab-scoped `sessionStorage`. Reload verifies it with the backend before opening a protected route. Logout clears the token and any stale return destination. A same-origin script can read the stored token, so XSS could expose it. There is no automatic renewal or server-side logout revocation for a copied token.
- Render’s free instance may cold-start after inactivity. Login and registration rate limits are per process and keyed to the direct socket peer, so multiple clients behind one proxy can share a budget.
- The client blocks repeated submits while a purchase is in flight. After an uncertain response, check My Bookings before retrying. Duplicate-purchase prevention is scoped to the active frontend flow.

## My AI Usage

| Tool | Actual contribution |
| --- | --- |
| ChatGPT | Helped analyze the assessment, plan the API and frontend architecture, divide the work into TDD stages, reason through defects and verification, and plan the production migration and deployment sequence. |
| Codex | Inspected and implemented the application in the repository, wrote and ran tests, diagnosed local and hosted failures, handled authorized Git operations, built the deployment workflow, verified releases, and prepared documentation and browser screenshots. Codex-assisted ImageGen produced illustrative category artwork used by the frontend. |
| Claude | Produced the authentication UI design reference and holographic login handoff under the earlier Eventora name. The handoff supplied the split-screen concept, Sora typography, ticket illustration, foil effects, JSX and CSS references, and a visual preview. Codex adapted the design to the existing authentication handlers, role checks, routes, and accessible form controls. |

### Review and correction

Suggestions were checked against the original assessment, repository code, and runtime behavior. Test-first work kept failures and fixes visible, including password visibility by keyboard and authenticated session restoration. React tests checked observable UI behavior, PostgreSQL fixtures exercised rollback and concurrency, and Chrome checked real navigation. The Vercel rollout exposed a mismatch between the configured project root and the prebuilt artifact. The workflow and provider setup were corrected and verified through another gated run. A Render hook response shows acceptance of the request. Live release verification also required the provider’s status and deployment SHA.

The project record shows that AI sped up planning, implementation, and repetitive verification. It also shows where independent checks mattered. Hosted settings and deployed versions needed provider evidence, and the test count alone says nothing about line coverage. The assessment author should confirm or add their personal reflection on how these tools affected their own workflow before submitting.

### Commit attribution and original records

Later AI-assisted commits use separate Codex and ChatGPT `Co-authored-by` trailers with two blank lines before the trailers. Earlier commits contain variations, including single OpenAI tool trailers and formatting differences. The original history preserves these differences. See the [Git and TDD evidence](docs/tdd-history.md).

The [AI conversation archive](prompts/README.md) preserves the supplied native share links and records reviewer access and session coverage gaps.
