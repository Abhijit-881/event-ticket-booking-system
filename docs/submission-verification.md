# TicketFlow final verification

Recorded on 13 December 2026 (IST). The hosted baseline is the branding release at [`d6479b4`](https://github.com/Abhijit-881/event-ticket-booking-system/commit/d6479b4e56403e6193c0b4b7231c19f8c465250a). The submission also includes the event-card booking change at [`47a64ee`](https://github.com/Abhijit-881/event-ticket-booking-system/commit/47a64ee).

## Hosted CI

[GitHub Actions run 49120707789](https://github.com/Abhijit-881/event-ticket-booking-system/actions/runs/49120707789) verified the branding release. Backend, Frontend, CI required, and Deploy production all succeeded. The [main CI workflow](https://github.com/Abhijit-881/event-ticket-booking-system/actions/workflows/ci.yml?query=branch%3Amain) shows the integration run and its deployment result.

| Test category | Passed | Scope |
| --- | ---: | --- |
| Backend unit | 190 | 21 Jest suites covering authentication, validation, event and booking logic, and database safety checks |
| Backend PostgreSQL E2E | 305 | 11 suites using actual PostgreSQL with disposable schemas and guarded migration and fixture commands |
| Frontend | 357 | Vitest and React Testing Library tests covering routes, sessions, API requests, and customer and administrator workflows |
| **Hosted total** | **852** | **Sum of the three hosted test executions above** |

CI also passed API Oxlint, frontend ESLint, TypeScript checks for both apps, Prisma schema validation, committed migrations on the disposable PostgreSQL database, and both production builds. The existing backend lint output includes non-blocking test-helper warnings.

## Event-card booking verification

The [RED commit](https://github.com/Abhijit-881/event-ticket-booking-system/commit/8b81a04) recorded four expected failures and 43 passing focused tests. After [GREEN](https://github.com/Abhijit-881/event-ticket-booking-system/commit/47a64ee), all 361 frontend tests passed. ESLint, TypeScript, and the frontend production build passed. Chrome used a loopback mock API to check the dashboard and Explore Events at 320, 390, 768, and 1440 px, including disabled booking and focus on the ticket form without an automatic submission.

## Measured coverage

Phase 9 ran `pnpm test:cov --runInBand` with Jest’s summary reporters against the frozen source. All 190 unit tests passed again. The figures describe the API files instrumented by the unit suite and exclude API E2E and frontend execution.

| Jest backend unit metric | Covered / measured | Result |
| --- | ---: | ---: |
| Statements | 407 / 723 | 56.29% |
| Branches | 245 / 466 | 52.57% |
| Functions | 64 / 109 | 58.71% |
| Lines | 364 / 649 | 56.08% |

Frontend and PostgreSQL E2E coverage percentages were not measured for this release. In particular, the frontend workspace has no configured Vitest coverage provider. Test counts and supported workflows provide different evidence from coverage percentages.

## Browser, concurrency, and integration evidence

- Phase 9 reran the [real Chrome workspace suite](../apps/api/test/integration/premium-workspace.real.cjs) using the branding release frontend and API, with the dedicated integration PostgreSQL database verified before the suite touched fixtures. It passed all five reported Node test entries, including the parent suite and its four subtests. The subtests covered public authentication screens, customer browsing and booking history, admin event and seat screens with dialog focus, and logout. Screens were checked at 390, 768, and 1440 px. The suite uses synthetic accounts and events and cleans up the records it creates. The [gallery](premium-redesign.md) includes 26 current captures, including four refreshed dashboard and Explore Events images taken with the event-card change and mock API fixtures.
- The current hosted PostgreSQL E2E run includes [atomic purchase and last-seat tests](../apps/api/test/booking-atomic.e2e-spec.ts), [cancellation and seat-restoration tests](../apps/api/test/booking-cancel.e2e-spec.ts), and [seat-addition tests](../apps/api/test/event-add-seats.e2e-spec.ts). These check transaction rollback, contention on event rows, and inventory after failures. They are already part of the 305 E2E total.
- The [historical full-stack report](integration-test-report.md) records the separate Chrome coverage of synchronized purchases, cancellations, capacity updates, and recovery from lost responses. Those historical runs and the Phase 9 browser captures are separate from the 852 hosted total. The full historical integration matrix was not re-executed in Phase 9.

## Production checks

Vercel returned `READY` for the production deployment with the matching `releaseCommit`. The owner confirmed the Render deployment of the same commit was **Live**. This evidence comes from the last release rollout. Phase 9 did not request a new deployment.

| Read-only check | Result |
| --- | --- |
| [Production frontend](https://incubyte-ticket-booking.vercel.app) and [API root](https://incubyte-ticket-booking-api.onrender.com/) | Both returned 200 over HTTPS. |
| Direct login, admin login, registration and My Bookings URLs | The Vercel app shell returned 200. The release’s public Chrome smoke also verified refresh and the anonymous My Bookings login redirect. |
| Browser CORS preflight | 204 for the exact frontend origin. An unapproved origin received no CORS permission. |
| Anonymous admin API | `GET /api/v1/admin/me` returned 401. |

Authenticated role checks used synthetic local accounts. No production accounts, events, or bookings were changed in Phase 9. Signed-in production checks still require an authorized browser session. Render Free may cold-start after inactivity. See the [deployment guide](ci.md) and the [earlier Phase 8 verification record](https://github.com/Abhijit-881/event-ticket-booking-system/blob/docs/phase8-production-verification/docs/ci.md).

## Submission checklist

The source is the supplied *Event Ticket Booking System Incubyte Assessment.pdf*. The [README](../README.md), [gallery](premium-redesign.md), this test report, and [TDD history](tdd-history.md) address the repository documentation and implementation deliverables. The public repository is available for the GitHub-link option, and the live URL is included.

- The [AI conversation archive](../prompts/README.md) preserves the supplied ChatGPT, Claude, and Codex links and documents gaps in reviewer access and complete session coverage.
- Customer event cards have a separate **Book** action that opens ticket selection. Sold-out and started events keep **View details** available and disable **Book**.
- The assessment author should confirm the personal reflection in **My AI Usage** and compare the repository’s initial commit timestamp with the actual assessment receipt time. That receipt time was not verified here.
- The assessment author submits the repository link after reviewing the remaining requirements.
