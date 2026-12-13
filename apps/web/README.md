# TicketFlow frontend

**Discover. Book. Experience.**

Register or sign in to browse, search, and filter upcoming events. Event details show price and availability. Signed-in users can choose a ticket quantity, receive a booking confirmation, and view or cancel eligible bookings from My Bookings. Administrators can create and edit events, delete eligible events, and add seats from the admin dashboard.

## Stack and prerequisites

The application uses React 19, TypeScript, Vite, React Router, and Tailwind CSS v4. Frontend tests use Vitest and React Testing Library.

Use Node.js 24 and pnpm 10.34.5, as pinned in the workspace. The verified environment used Node.js 24.21.0. Run the PowerShell commands below from the repository root. Interactive workflows require a running API and its local PostgreSQL database. The frontend test suite uses mocks and runs independently of the API and database.

## Local setup

```powershell
pnpm install --frozen-lockfile
Copy-Item apps/web/.env.example apps/web/.env
```

Copy the example only when setting up a new local environment. Set the backend origin in `apps/web/.env` using the following local value.

```dotenv
VITE_API_BASE_URL=http://localhost:3000
```

Use the scheme, hostname, and port. The client supplies complete endpoint paths such as `/api/auth/login` and `/api/v1/events/:id`. Leave `/api` and `/api/v1` out of the origin. Vite exposes this setting to the browser, so use it only for public configuration.

Follow the [backend setup guide](../../docs/backend-setup.md) to configure PostgreSQL and start the API in a separate terminal with `pnpm dev:api`. In the API environment, set `CORS_ALLOWED_ORIGINS=http://localhost:5173` for the default Vite dev server. Allow the exact frontend origin actually in use, including its port, and use the deployed frontend origin in production. The UI sends bearer tokens in the `Authorization` header. `CORS_ALLOW_CREDENTIALS` can stay at its default of `false`.

```powershell
pnpm dev:web
```

Open the URL printed by Vite. Use **Create account** to register a regular user. For an administrator account, follow the local admin bootstrap instructions in the backend setup guide.

## Test and verify

```powershell
pnpm --filter web test --pool=threads
pnpm --filter web test:watch
pnpm --filter web lint
pnpm --filter web exec tsc -b
```

## Build and preview

Set `VITE_API_BASE_URL` for the intended API before building. Vite embeds the value at build time. Rebuild after changing it.

```powershell
pnpm --filter web build
pnpm --filter web preview
```

The build writes to `apps/web/dist`. For local API calls from the preview, add the exact preview origin printed by Vite to the backend allowlist, typically `http://localhost:4173`. A deployment host must serve `index.html` for frontend routes such as `/bookings` so direct links and refreshes reach React Router.

## Documentation

- [Frontend architecture, routes, and workflows](../../docs/frontend-architecture.md)
- [Frontend test report and TDD evidence](../../docs/frontend-test-report.md)
- [Backend API reference](../../docs/backend-api.md)
