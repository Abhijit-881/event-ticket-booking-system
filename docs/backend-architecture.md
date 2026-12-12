# Backend architecture and database safety

## Application structure

`AppModule` composes the Users, Auth, Events, and Bookings modules. Controllers map HTTP routes and DTOs to service calls. Services own business rules and use the injected `PrismaService` for persistence. The global validation pipe rejects undeclared request fields. The JWT guard verifies the caller and loads the user from PostgreSQL, while the role guard enforces role metadata on protected handlers.

Public registration hashes passwords with bcrypt and always assigns `USER`. Admin creation is a separate local CLI workflow. Event listing and search require an authenticated user, while event detail is public. Event writes and seat additions require `ADMIN`. Booking and cancellation take the user ID from the authenticated request.

## Data and inventory

| Model | Integrity and indexes |
| --- | --- |
| `User` | UUID primary key, unique email, and `USER` or `ADMIN` role. Passwords are stored as hashes. |
| `Event` | UUID primary key and unique event code. `eventDate` has millisecond precision with time zone. Indexes support `eventDate` and `(category, eventDate)` queries. PostgreSQL checks require positive capacity and keep available seats between zero and capacity. An insert trigger initializes availability from capacity. |
| `Booking` | UUID primary key and unique booking code. Required foreign keys reference `User` and `Event` with `RESTRICT` on delete and update. Indexes support user history `(userId, createdAt DESC, id DESC)` and event/status queries `(eventId, status)`. The status is `CONFIRMED` or `CANCELLED`. |

Event and booking ticket prices use `DECIMAL(12,2)`. A booking stores a price snapshot and a `DECIMAL(22,2)` total calculated in PostgreSQL using exact numeric arithmetic. SQL checks enforce positive quantity, nonnegative and non-NaN prices and totals, exact price-times-quantity totals, and nonblank booking codes. A later event price change leaves existing booking totals intact.

Booking takes an event row lock, checks the start time and available seats, deducts inventory, and inserts the booking in one transaction. Cancellation locks the same event first, rechecks ownership and status, restores the persisted quantity, and marks the booking `CANCELLED` in one transaction. Capacity changes use the same event lock and derive availability from the existing unavailable seat count. That shared lock serializes inventory operations for each event. If a transaction fails, its booking and inventory writes roll back together.

PostgreSQL enforces the restrictive foreign keys inside event deletion, including when a booking insert and delete race. A confirmed or cancelled booking blocks deletion of its event and preserves the history and inventory. An event without references can be deleted.

## Browser access

CORS uses an explicit allowlist of frontend HTTP(S) origins. Wildcards are rejected. An omitted allowlist outside production grants no browser cross-origin permission. Invalid origins and a missing production allowlist fail at startup. Allowed methods are GET, POST, PUT, PATCH, DELETE, and OPTIONS. Allowed headers are `Content-Type` and `Authorization`. Browser credential sharing defaults to off.

## Database safety

The local development database is `event_ticket_booking`. Database-backed tests use `event_ticket_booking_test`. Both use port `5433` and schema `public`. Unit tests can run without a usable PostgreSQL connection.

1. **Before connection**, the Jest E2E setup requires test mode and validates `TEST_DATABASE_URL`. There is no fallback to the development URL. The validator restricts the host to `localhost`, `127.0.0.1`, or `[::1]`, checks the port, database, and schema, and rejects unsupported connection parameters. The E2E setup also sets the process's default datasource to the validated test URL.
2. **After connection**, a read-only identity query checks the actual database name, port, current schema, and IPv4 or IPv6 loopback server address. The Prisma service verifies identity before app initialization completes, and direct fixture clients verify before fixture operations. A mismatch or missing identity aborts setup and closes the connection. The admin bootstrap integration fixture separately verifies its disposable schema.

In test mode, the Prisma CLI configuration checks both boundaries before migration execution. It passes the verified address through the schema's `DATABASE_URL` lookup and keeps credentials out of the object passed to `defineConfig()`. Test-mode tracing is suppressed before Prisma Client and the schema engine start. The [verification report](backend-test-report.md) records the wildcard-debug regression and migration checks.

The Prisma schema engine opens a separate connection using the verified numeric address. Pinning prevents a second `localhost` resolution, but it cannot guarantee that the same server remains at that address between connections.

The three committed migrations successfully replayed from an empty database on the local PostgreSQL server. The isolated replay matched the test database baseline. The disposable database was removed after its identity and ownership were verified. See the [migration replay results](backend-test-report.md#migration-verification).
