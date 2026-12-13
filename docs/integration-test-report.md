# Final full-stack acceptance report

## Tested release and environments

The tested source was `0e56fb3cf7b87d0ca7882b7b3a5caeb6a875c97e`. Application code was identical to `6059a13fcf7fa757c5bcdb709847e6a7909de95d`. The acceptance harness now recognizes the retained confirmed and cancelled fixtures by ID, ownership, and status. This lets the discovery suite run after cancellation testing without resetting booking history.

| Environment | Verification |
| --- | --- |
| Backend unit | Jest ran with deliberately unusable database URLs. The database safety probes used test doubles. |
| Backend PostgreSQL E2E | The test URL and connected identity guards pinned PostgreSQL to the approved `event_ticket_booking_test` database, `public` schema, on loopback port 5433. Prisma used the verified IPv6 address `[::1]`. |
| Frontend | Vitest, jsdom, and React Testing Library ran with fixture and request mocks. |
| Real integration | Chrome used native Fetch against Vite at `http://localhost:5173` and NestJS at `http://localhost:3000`. PostgreSQL 17.10 at `127.0.0.1:5433` served only `event_ticket_booking_integration`, schema `public`, for these browser runs. |

The isolated integration database contained two synthetic users, two events, and two bookings before and after acceptance. Its connection identity was checked before fixture writes. Temporary records were removed. The retained confirmed and cancelled bookings, event prices, seat counts, and timestamps were unchanged. The development database was untouched.

## Measured results

| Suite or group | Suites or files | Passed | Failed | Skipped | Runner duration |
| --- | ---: | ---: | ---: | ---: | ---: |
| Backend unit | 21 | 190 | 0 | 0 | 55.097s |
| Backend PostgreSQL E2E | 11 | 305 | 0 | 0 | 76.374s |
| Frontend Vitest | 11 | 309 | 0 | 0 | 41.56s |
| Live authentication | 1 | 9 | 0 | 0 | 65.486s |
| Live discovery and booking | 1 | 7 | 0 | 0 | 6.334s |
| Live booking history and cancellation | 1 | 6 | 0 | 0 | 5.811s |
| Live administrator workflow | 1 | 8 | 0 | 0 | 6.657s |
| Live security, concurrency, and failure recovery | 1 | 10 | 0 | 0 | 6.343s |
| **Total** | **48** | **844** | **0** | **0** | |

Counts include each suite once. Runner durations exclude the separate cooldowns between live groups. The authentication suite's own wait for its registration budget is included. Frontend coverage was not measured because a Vitest coverage provider is not installed. The standalone [backend report](backend-test-report.md) and [frontend report](frontend-test-report.md) record earlier verification at their stated commits.

## Acceptance against the Incubyte assessment

Reviewed against the supplied *Event Ticket Booking System Incubyte Assessment.pdf*. The required API contract and the additional versioned event detail route are documented in the [API reference](backend-api.md). The [frontend architecture guide](frontend-architecture.md) describes UI routes, access policies, and workflows.

| Requirement | Evidence from this run |
| --- | --- |
| Register and sign in, with JWT and roles | Registration assigned USER and persisted a bcrypt hash. Real browser sign-in, return paths, logout, session invalidation, USER restrictions, and ADMIN access passed. |
| PostgreSQL persistence and event discovery | Upcoming listing excluded started events. Search passed for names, venues, categories, inclusive UTC date bounds, exact price bounds, and combined filters. |
| Ticket quantity, timing, and inventory | Three tickets at 199.99 persisted as 599.97. Invalid quantities, sold-out or started events, and nonexistent events were rejected. A last-seat race produced one successful purchase and one conflict. Each event card links to its details, where booking controls appear for eligible events. |
| History and cancellation | Users saw only their bookings. Cancellation rejected foreign, started, and previously cancelled bookings. Two competing cancellations restored seats once. History retained the original unit price and total after an event price change. |
| Administrator event and inventory management | Create, full update, delete, and add-seats worked through the UI. Occupied-seat and retained booking constraints were enforced. Concurrent seat addition, purchases, and cancellation preserved inventory. |
| Responsive React and Tailwind UI and feedback | Current Chrome runs exercised the real workflows, loading, empty states, errors, confirmation, and recovery. Earlier responsive viewport checks are recorded in the frontend report. |
| Security, reliability, and TDD | Invalid, expired, and tampered tokens, forbidden fields, CORS, throttling, and diagnostic handling were verified. The backend E2E suite reran the booking and transaction rollback scenarios. Current Chrome checks verified recovery after a failed read, lost booking and cancellation responses, and a failed refresh after successful purchase. |

### Pagination and Git evidence

- RED `abed8c79bc1e2f53572d0200c304e405ff54682d` recorded two Vitest failures and one live Chrome failure when page two became invalid after an external deletion.
- GREEN `3d0b2a1aa740007808bc6e318ff5198a33ebbde2` recovered to the last valid page and preserved the true empty state. Both Vitest cases and the real admin regression passed.
- The history audit found at least one AI co-author trailer in every reviewed commit. The Phase 7 commits present during the audit use both repository-standard trailers with two preceding blank lines. There were 54 earlier commits with trailer or spacing variations. Their hashes and attribution were preserved.

## Quality and repository checks

| Check | Result |
| --- | --- |
| Database safety preflight | Guard regression tests passed. Backend integration and browser integration used their respective verified databases. |
| Prisma validation and migration status | Schema valid. All three migrations present and up to date in the approved automated test database. |
| Lint | Frontend ESLint passed. API Oxlint passed with seven existing unbound-method warnings in test and test-helper files. |
| TypeScript | Frontend and backend passed. |
| Production builds | Nest build passed. Vite built 122 modules in 456 ms. |
| Git and artifact checks | `git diff --check` passed. The targeted scan found no known local credentials or token literals. Credential-shaped historic matches were synthetic fixtures or setup placeholders. Actual environment files, temporary browser data, dependencies, coverage, and build output stayed outside Git. |

### Reproduce the runs

From the repository root, use the settings in the [backend setup guide](backend-setup.md) for the automated test database and the [integration plan](integration-test-plan.md) for the already isolated local browser stack.

```powershell
pnpm test --runInBand
pnpm test:e2e --runInBand
pnpm --filter web test --pool=threads
```

For the live suites, use a quiet login rate-limit window, leave both fixture retention flags unset, and keep the existing retained fixture profile. These pauses preserve the live per-client login budget.

```powershell
pnpm --filter api exec node --test test/integration/auth.real.cjs
Start-Sleep -Seconds 60
pnpm --filter api exec node --test test/integration/discovery-booking.real.cjs
pnpm --filter api exec node --test test/integration/booking-history.real.cjs
Start-Sleep -Seconds 60
pnpm --filter api exec node --test test/integration/admin.real.cjs
Start-Sleep -Seconds 60
pnpm --filter api exec node --test test/integration/security-inventory.real.cjs
```

## Limitations and verdict

Acceptance passed for the assessment application scope exercised here. An uncertain purchase blocks another submit in the active form and directs the user to booking history. Reloading or revisiting can permit a separate intentional purchase, because duplicate-purchase prevention is not persistent. Phase 8.10 adds tab-scoped JWT restoration through the authenticated profile endpoint. The seven non-blocking lint warnings concern test helpers.

Deployment, CI/CD, screenshots, final AI usage reflection, and conversation exports remain separate deliverables.
