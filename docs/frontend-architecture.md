# Frontend architecture

The React and TypeScript application lives in `apps/web`. Vite starts the development server and builds the client. `App` mounts one React Router `BrowserRouter` and an authentication provider. The shared layout renders the site navigation and a semantic main region around the active page.

| Source directory | Responsibility |
| --- | --- |
| `src/auth` | Registration and login forms, session context, and route guards |
| `src/routes` | Route definitions, redirects, and fallback pages |
| `src/api` | Typed HTTP requests, API origin validation, and error handling |
| `src/events` | Event listing, filters, detail views, and shared date, price, and request utilities |
| `src/bookings` | Ticket purchase, confirmation, history, and cancellation |
| `src/admin` | Upcoming-events dashboard, shared create and edit form, and inventory actions |
| `src/components`, `src/layouts` | Navigation, inputs, buttons, status badges, feedback states, and page layout |
| `src/test` | Test setup for Vitest and Testing Library |

## Routes

| Path | Access | Behavior |
| --- | --- | --- |
| `/` | Anyone | Opens the matching dashboard after sign-in |
| `/register` | Public | Creates a regular user and returns to login |
| `/login` | Public | Customer sign-in. Opens `/dashboard` by default, or the appropriate admin portal for an administrator. |
| `/admin/login` | Public | Administrator sign-in. Opens `/admin` by default and rejects customer accounts. |
| `/dashboard` | Signed in | Customer workspace with upcoming events and booking activity |
| `/events` | Signed in | Lists upcoming events and supports filtering and pagination |
| `/events/:id` | Public | Shows event details. Booking requires sign-in. |
| `/bookings` | Signed in | Shows the caller's booking history and eligible cancellation actions |
| `/account` | Signed in | Shows the current account profile |
| `/admin` | ADMIN | Shows upcoming events and management actions |
| `/admin/events`, `/admin/seats` | ADMIN | Opens event management or seat management |
| `/admin/account` | ADMIN | Shows the administrator account profile |
| `/admin/events/new` | ADMIN | Creates an event |
| `/admin/events/:id/edit` | ADMIN | Loads an event and submits a full update |
| `/unauthorized` | Public | Displays the access-denied page |
| Any other path | Public | Displays the page-not-found screen |

## Authentication and HTTP

React Context provides the current user, access token, and login, logout, and authenticated request functions. One app-wide session fits Context without a separate state library. The app stores only the access JWT in `sessionStorage`. On reload it verifies the token with `GET /api/v1/auth/me` and takes the user and role from that response before rendering protected content. A valid session keeps the current route. A temporary verification failure keeps protected content hidden and offers a retry. Explicit logout clears the token and opens the portal login without a saved return destination. The next sign-in opens the matching dashboard, while safe protected deep links can still return to their destination.

Scripts running on the frontend origin can read `sessionStorage`. An XSS vulnerability could expose the bearer token. The application retains no password or profile in storage and does not extend the JWT expiry or renew it automatically. Client logout removes the local token. A copied token can still be used until its original expiry if the API accepts it.

Route guards and navigation use the session role. Login checks the original return URL before matching its path against approved routes. Valid trailing slashes, query strings, and fragments are preserved. External and malformed destinations fall back to `/dashboard` for customers or `/admin` for administrators. Backend guards enforce authorization independently of the frontend.

The shared client uses native Fetch for JSON, bearer headers, query encoding, and cancellation. It requires an HTTP(S) origin in `VITE_API_BASE_URL`, uses explicit versioned and unversioned paths, rejects redirects, and omits cookies. It handles empty `204` responses and exposes HTTP status to feature code so screens can use safe, action-specific feedback. A protected `401` clears the session that issued the request. A `403` leaves that session intact. The client does not automatically retry writes.

## User and administrator workflows

- **Discover events.** Sign in to browse upcoming events using `GET /api/events`. Apply name, venue, category, date, or price filters through `GET /api/events/search`. The UI uses the backend's pagination metadata. Event details use the public `GET /api/v1/events/:id` route.
- **Buy tickets.** Open a future event with available seats, sign in if needed, and enter a whole ticket quantity within the displayed availability. The estimate uses integer arithmetic on the decimal price. The API validates actual inventory and returns the booking code and exact total. The UI displays the confirmation and refreshes availability.
- **Manage bookings.** My Bookings shows confirmed and cancelled bookings with their stored prices and totals. The UI offers cancellation on a confirmed booking before its event starts. A native dialog asks for confirmation, then the frontend reconciles the result with the booking history.
- **Manage events.** An administrator opens the dashboard, which lists upcoming events because it uses the existing `GET /api/events` endpoint. Create and edit share a form that submits only writable fields. The editor sends the event time as a UTC instant. Administrators can add seats or confirm deletion from the dashboard. The API remains authoritative for capacity, availability, roles, and booking-related deletion restrictions. See the [backend API contracts](backend-api.md).

## Reliability and accessibility

Read effects cancel obsolete requests with `AbortController` and ignore late results. Session-scoped booking and admin views discard responses from earlier sessions. Pending controls and synchronous in-flight checks prevent repeated clicks from sending duplicate writes within the active view. An uncertain outcome prompts the user to check booking history or refresh the relevant records before retrying.

Tailwind v4 tokens in `src/index.css` supply common colors and typography. Reusable components keep form labels, linked validation errors, loading announcements, error messages, empty states, and text status labels consistent. Responsive grids and wrapping keep long names, booking codes, and exact totals readable. Mobile navigation exposes its expanded state. Dialogs support keyboard dismissal when idle and restore focus when closed. Event cards display IST. Event details and booking history display UTC. Ticket amounts preserve stored decimal text.

See the [frontend verification report](frontend-test-report.md) for test scope and browser evidence.
