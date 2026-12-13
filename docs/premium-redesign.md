# Premium Indigo frontend

The customer workspace links to the dashboard, event discovery, booking history and account profile. The administrator workspace adds event management and seat management, with event creation and editing available from Manage Events. Both use the existing API and its role checks. The dashboards display counts from API responses. Administrator seat totals describe the current page.

| Screen | Desktop | Mobile |
| --- | --- | --- |
| Sign in | [1440 px](screenshots/login-desktop.png) | [390 px](screenshots/login-mobile.png) |
| Registration | [1440 px](screenshots/registration-desktop.png) | [390 px](screenshots/registration-mobile.png) |
| Customer dashboard | [1440 px](screenshots/customer-dashboard-desktop.png) | [390 px](screenshots/customer-dashboard-mobile.png) |
| Explore Events | [1440 px](screenshots/explore-events-desktop.png) | [390 px](screenshots/explore-events-mobile.png) |
| Event details and ticket selection | [1440 px](screenshots/event-details-desktop.png) | [390 px](screenshots/event-details-mobile.png) |
| My Bookings | [1440 px](screenshots/my-bookings-desktop.png) | [390 px](screenshots/my-bookings-mobile.png) |
| My Account | [1440 px](screenshots/customer-account-desktop.png) | [390 px](screenshots/customer-account-mobile.png) |
| Administrator dashboard | [1440 px](screenshots/admin-dashboard-desktop.png) | [390 px](screenshots/admin-dashboard-mobile.png) |
| Manage Events | [1440 px](screenshots/manage-events-desktop.png) | [390 px](screenshots/manage-events-mobile.png) |
| Create Event | [1440 px](screenshots/create-event-desktop.png) | [390 px](screenshots/create-event-mobile.png) |
| Edit Event | [1440 px](screenshots/edit-event-desktop.png) | [390 px](screenshots/edit-event-mobile.png) |
| Manage Seats | [1440 px](screenshots/manage-seats-desktop.png) | [390 px](screenshots/manage-seats-mobile.png) |

The screenshots use synthetic events, accounts and bookings served by the API in the isolated acceptance environment. The music and theatre illustrations are bundled locally. Event categories without artwork and failed images use a decorative fallback.

## Acceptance results

| Check | Result |
| --- | --- |
| Backend unit | 190 passed |
| PostgreSQL E2E | 305 passed |
| Frontend Vitest | 317 passed |
| Real Chrome and API | 44 scenarios passed across six suites |
| Quality | Frontend ESLint, API Oxlint, TypeScript, Prisma validation and both production builds passed |

Chrome verified registration and sign-in, discovery and filtering, booking confirmation, cancellation and restored inventory, account profiles, administrator event writes and seat additions, and access restrictions. The synchronized last-seat and cancellation scenarios preserved inventory. Visual review covered 15 screens at 390, 768 and 1440 pixels.

## Browser verification

After following the [isolated integration setup](integration-test-plan.md) with its synthetic USER and ADMIN fixtures, run:

```powershell
pnpm --filter api exec node --test test/integration/premium-workspace.real.cjs
```

Set `PREMIUM_SCREENSHOTS=1` to regenerate screenshots. The browser suite checks desktop, tablet and mobile widths at 1440, 768 and 390 pixels. It creates identifiable synthetic fixtures and removes them through the guarded integration connection. The functional customer, administrator and concurrency journeys also use the separate Phase 7 browser suites.

The application stores its JWT in memory. Reloading calls for a new sign-in. My Account is a read-only profile. Event management displays upcoming events from the existing listing endpoint.
