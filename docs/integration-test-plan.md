# Full-stack integration test plan

## Task 7.1 baseline and isolation

The smoke test used the integrated release at `f48f9dd4c145bc08f9dae5990939f3025ba743a0`. The React browser application used Vite at `http://localhost:5173`. The NestJS API ran at `http://localhost:3000`. Vite received `VITE_API_BASE_URL=http://localhost:3000`. Requests use their full documented paths, including the versioned detail route. See the [frontend setup](../apps/web/README.md) and [API reference](backend-api.md).

The dedicated database is `event_ticket_booking_integration` on PostgreSQL **17.10**, TCP `127.0.0.1:5433`, schema `public`. The local PostgreSQL maintenance connection was verified read-only before checking name availability. The new database was created from `template0` with a dedicated owner role without superuser, role creation, database creation, or replication privileges. A read-only connection verified the actual server address, port, database, schema, owner, and empty inventory schema before migrations. The configuration uses a numeric loopback address and a process-level override from an ignored local integration profile. It uses development mode because the automated test guard is deliberately restricted to the existing test database. The development and automated test databases were never opened or targeted for migration or cleanup.

The following repository commands ran with the isolated integration profile:

```powershell
pnpm --filter api exec prisma migrate deploy
pnpm --filter api exec prisma migrate status
pnpm --filter api exec prisma validate
```

Prisma applied the three committed User, Event, and Booking migrations, reported the database up to date, and validated the schema. The catalog check confirmed three successful migration records, all three application tables, 13 validated application constraints, 10 application indexes, two Booking foreign keys with update and delete restrictions, and the Event inventory initialization trigger. The API held a connection under the integration role. After the smoke test the User, Event, and Booking tables each contained zero records.

## Smoke results

| Check | Observed result |
| --- | --- |
| NestJS startup | Started with the integration target, a temporary signing secret, and normal validation, auth, CORS, and rate limiting |
| Public root and protected listing | `GET /` returned `200` and `Hello World!`. Anonymous `GET /api/events` returned `401`. |
| Chrome pages | Login and registration rendered. Client-side links worked, registration survived refresh, and a direct signed-out visit to `/bookings/` redirected to login. |
| Real browser login | Chrome used native Fetch. `OPTIONS /api/auth/login` returned `204`, then the POST for a nonexistent synthetic account returned `401`. Both responses allowed `http://localhost:5173`. The UI displayed “Invalid email or password.” and stayed signed out. |
| CORS controls | Allowed preflight advertised `Authorization` and `Content-Type` and exactly GET, POST, PUT, PATCH, DELETE, and OPTIONS. The unapproved origin received no CORS permission on its `404` preflight or its `401` listing response. Credential sharing was absent. |
| Browser diagnostics | No failed login network transport, uncaught application exceptions, or unexpected console errors were observed. The HTTP `401` was expected. |

## Contract audit and items to verify

- Registration sends name, email, and password. Login expects the public user fields and `accessToken` in one object. Protected requests use a JWT bearer header. Signed-out and non-admin routes use frontend guards, and the backend checks identity and role independently.
- Discovery uses `GET /api/events` and `GET /api/events/search` with authenticated pagination. Event details and the edit form read the public `GET /api/v1/events/:id`. The create form sends `POST /api/events`, full edit sends `PUT /api/events/:id`, and deletion handles an empty `204`. Booking sends a JSON integer `tickets`, seat additions send a JSON integer `seats`, and cancellation uses a bodyless POST.
- The editor converts local form time to an explicit UTC instant. Search dates are inclusive UTC date bounds. Booking and cancellation close at the exact event-start instant. Test an offset crossing UTC midnight and confirm the timestamp in PostgreSQL and on screen.
- Ticket price writes use a bounded JSON number, and persisted price and total responses are decimal strings. Expected outcomes should be compared as exact values. A later event price change must preserve the earlier booking snapshot.
- The backend locks the event row for purchase, cancellation, and capacity changes. The frontend handles conflict statuses and uncertain results, and PostgreSQL governs seat counts and booking ownership. Aborted browser requests can still have committed server-side. Check history or refresh inventory before retrying.
- No blocking implementation defect was reproduced in Task 7.1. Admin provisioning is a configuration constraint for subsequent stages. The bootstrap CLI accepts the development database name or its guarded test path, so it cannot create an admin in the dedicated integration database. Agree on a fixture-provisioning method scoped to this isolated database before admin scenarios. Public registration always creates a regular user.
- The Nest dev command listens on a wildcard interface. The smoke used loopback only. Keep the development service off exposed networks. Browser refresh restores valid tab sessions through the authenticated profile endpoint. Persistent duplicate-purchase prevention across reloads remains a Phase 7.6 review item.

## Phase 7 test matrix

Use fresh per-run synthetic email addresses at `example.invalid` and event codes such as `INT-CONCERT-<run>`. Keep all fixtures in the integration database. Record generated UUIDs and verify state with read-only queries. Keep real credentials and tokens out of captured evidence.

| Stage | Scenarios and synthetic data | Expected HTTP responses | Database and UI acceptance |
| --- | --- | --- | --- |
| **7.2 Authentication** | Register two regular users, repeat one email, test invalid and valid login, then check logout, refresh, and trailing-slash return. Use separate browser sessions. | Register `201`, duplicate `409`, invalid credentials `401`, valid login `200`, protected read after logout `401` when requested without a token. | Each unique registration creates one USER with a bcrypt hash and no leaked password field. Navigation reflects the session, valid return paths survive login, reload retains a verified session, and logout clears access and return state. |
| **7.3 Discovery and booking** | Provision a future concert with 10 seats at 19.95, a past event, and an offset timestamp near UTC midnight. Exercise combined filters, pagination, detail, and a two-ticket purchase. | List, search, and detail `200`, malformed filter `400`, book `201`, over-capacity or started-event purchase `409`. | Upcoming list excludes past events. Filters and UTC display match stored dates. Exactly one confirmed booking stores price 19.95 and total 39.90, leaving eight available seats. The UI shows the code and refreshed inventory. |
| **7.4 History and cancellation** | Use the confirmed two-ticket booking and a second regular user. Check visibility, cancel as owner, retry, and exercise a booking for a started event. | History `200`, first cancellation `200`, owner retry and started-event conflict `409`, foreign booking `404`. | The owner's history retains the cancelled booking and exact stored values. Only the first cancellation restores two seats. The second user cannot see or cancel the booking. |
| **7.5 Admin workflows** | Use an approved integration ADMIN fixture and a regular-user control. Create and fully edit an event, add seats to a partially booked event, delete an unreferenced event, and attempt deletion with booking history. | Create `201`, edit and add seats `200`, delete `204`, referenced delete or duplicate code `409`, regular-user write `403`. | Added capacity increases total and available seats by the same amount. Edits cannot undercut unavailable seats. Referenced data remains intact. UI management actions and success or conflict messages match the API. |
| **7.6 Security, concurrency, and failure** | Use a one-seat event and two independent authenticated clients. Exercise concurrent purchase and cancellation, invalid and expired tokens, throttling, and an uncertain response. Use isolated failure controls only. | Last-seat contest yields one `201` and one `409`. Concurrent cancellation yields one `200` and one `409`. Invalid auth returns `401`, throttling returns `429` with `Retry-After` when the budget is exhausted. | At most one confirmed booking consumes the last seat. Cancellation restores it once. Failed writes leave no partial records. UI shows safe guidance and sends no automatic mutation retry. Assess retry across reloads with persistent idempotency out of scope for this setup. |
| **7.7 Acceptance** | Repeat the user and admin journeys in independent browser sessions with a new synthetic run. Exercise refresh, mobile navigation, confirmation, and a guarded admin route. | Registration `201`, sign-in and reads `200`, purchase `201`, cancellation and seat addition `200`, deletion of a disposable event `204`. | Validate final booking status, monetary snapshot, and invariant `0 ≤ availableSeats ≤ totalSeats`. Confirm frontend results against real responses and PostgreSQL before recording full-stack acceptance. |

## Restart the verified local environment

The startup commands were `pnpm dev:api` and `pnpm dev:web --host localhost --port 5173 --strictPort`. Check ports 3000 and 5173 before starting another copy. In a fresh PowerShell session at the repository root, load the existing ignored profile into the API process without displaying it and check the pinned target:

```powershell
foreach ($line in Get-Content -LiteralPath apps/api/.env.integration.local) {
  $pair = $line.Split('=', 2)
  if ($pair.Count -eq 2) {
    [Environment]::SetEnvironmentVariable($pair[0], $pair[1], 'Process')
  }
}
$target = [uri]$env:DATABASE_URL
if ($env:NODE_ENV -cne 'development' -or $target.Scheme -cne 'postgresql' -or
    $target.Host -cne '127.0.0.1' -or $target.Port -ne 5433 -or
    $target.AbsolutePath -cne '/event_ticket_booking_integration' -or
    $target.Query -cne '?schema=public') {
  throw 'Invalid integration target'
}
$env:CORS_ALLOWED_ORIGINS = 'http://127.0.0.1:5173'
pnpm dev:api
```

In a separate PowerShell session:

```powershell
$env:VITE_API_BASE_URL = 'http://127.0.0.1:3000'
pnpm dev:web --host 127.0.0.1 --port 5173 --strictPort
```

The integration database and both running processes were retained for the next task. The profile and temporary logs stay outside Git. This setup verified a rejected login without creating persistent fixtures. Successful authentication and feature workflows remain to be tested in the stages above.
