# TicketFlow frontend gallery

Customers sign in at `/login` and land on their dashboard, with links to Explore Events, My Bookings and My Account. Administrators sign in at `/admin/login` and land in the Admin Portal, with links for managing events, creating events, managing seats and viewing their account. Both forms use the existing API and its role checks. See [local administrator setup](backend-setup.md#create-the-first-local-administrator) for provisioning and testing both roles. Dashboard counts come from the API. Administrator seat totals describe the current page.

| Screen | Desktop | Mobile |
| --- | --- | --- |
| Customer Login | [1440 px](screenshots/login-desktop.png) | [390 px](screenshots/login-mobile.png) |
| Admin Login | [1440 px](screenshots/admin-login-desktop.png) | [390 px](screenshots/admin-login-mobile.png) |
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

The screenshots use synthetic accounts, events and bookings. The refreshed customer dashboard and Explore Events captures use a loopback mock API to show the Book control on available and sold-out events. The other current gallery captures use the guarded local integration database. The event images are bundled locally.

The TicketFlow login screens adapt Claude’s holographic design handoff. Both portals use the CSS-rendered ticket and its foil animation. At narrow widths the sign-in form comes first, with the ticket underneath. The animation and button movement respect reduced-motion preferences. The locally hosted [Sora font](https://fontsource.org/fonts/sora/about) is distributed with its [SIL Open Font License](../apps/web/public/fonts/Sora-OFL.txt).

### Compact event cards

These before-and-after screenshots record the original event-card redesign and retain the branding from that release.

| Explore Events viewport | Before | After |
| --- | --- | --- |
| Desktop, 1440 px | [Screenshot](screenshots/event-cards-before-1440.png) | [Screenshot](screenshots/event-cards-after-1440.png) |
| Tablet, 768 px | [Screenshot](screenshots/event-cards-before-768.png) | [Screenshot](screenshots/event-cards-after-768.png) |
| Mobile, 390 px | [Screenshot](screenshots/event-cards-before-390.png) | [Screenshot](screenshots/event-cards-after-390.png) |

The grid uses the available content width. Chrome showed one, two, three and four columns at 390, 768, 1440 and 1920 pixels respectively. At 1440 px, the first row changed from roughly 263 × 565 px per card to 356 × 392 px. Card timestamps display IST. Event Details and booking history retain their UTC display, and ticket amounts retain their exact decimal presentation.

The images under `apps/web/public/art/` are original illustrative assets generated with OpenAI ImageGen for this project. The existing concert and theatre covers remain in use. The new prompts depict a stand-up microphone on a brick stage (`comedy-stage.jpg`), an indigo keynote stage (`tech-conference.jpg`), a floodlit cricket stadium (`cricket-stadium.jpg`), Indian street food at dusk (`street-food.jpg`), and a warmly lit event entrance (`event-fallback.jpg`). The artwork represents categories and fictional demo events.

### Event schedule picker

Create Event and Edit Event share a date calendar and separate hour, minute and AM/PM controls. The preview shows IST, while the API still receives a UTC timestamp. An unchanged edit keeps its original seconds and milliseconds. [Desktop screenshot](screenshots/event-schedule-desktop.png) · [Mobile screenshot](screenshots/event-schedule-mobile.png)

## Historical redesign acceptance results

See the [final test report](submission-verification.md) for the frozen TicketFlow release and the Phase 9 capture run.

| Check | Result |
| --- | --- |
| Backend unit, redesign baseline | 190 passed |
| PostgreSQL E2E, redesign baseline | 305 passed |
| PostgreSQL E2E, portal regression | 204 passed |
| Frontend Vitest | 325 passed |
| Real Chrome and API | 44 scenarios passed across six suites |
| Quality | Frontend ESLint, API Oxlint, TypeScript, Prisma validation and both production builds passed |

Chrome verified registration, both sign-in pages, discovery and filtering, booking confirmation, cancellation and restored inventory, account profiles, administrator event writes and seat additions, and access restrictions. The synchronized last-seat and cancellation scenarios preserved inventory. Responsive checks covered 16 screens at 390, 768 and 1440 pixels.

## Browser verification

After following the [isolated integration setup](integration-test-plan.md) with its synthetic USER and ADMIN fixtures, run:

```powershell
pnpm --filter api exec node --test test/integration/premium-workspace.real.cjs
```

Set `PREMIUM_SCREENSHOTS=1` to regenerate screenshots. The browser suite checks desktop, tablet and mobile widths at 1440, 768 and 390 pixels. It creates identifiable synthetic fixtures and removes them through the guarded integration connection. The functional customer, administrator and concurrency journeys also use the separate Phase 7 browser suites.

The application stores only its JWT in tab session storage. Reloading restores a session after backend verification while the token is valid. My Account is a read-only profile. Event management displays upcoming events from the existing listing endpoint.
