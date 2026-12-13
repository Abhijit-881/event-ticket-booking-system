# Backend setup

The backend runs on NestJS 11 and TypeScript with Prisma 6.19 and PostgreSQL 17. Jest and Supertest exercise the service logic and HTTP API. The verified environment used Node.js 24.21.0, pnpm 10.34.5 (pinned in the workspace), and PostgreSQL 17.10. Use PowerShell 7 for the examples below. Run workspace commands from the repository root.

| Location | Contents |
| --- | --- |
| `apps/api/src` | API entry point, feature modules, services, and admin bootstrap CLI |
| `apps/api/prisma` | Prisma schema and committed migrations |
| `apps/api/test` | PostgreSQL E2E suites, database safety probes, and fixture helpers |
| `apps/web` | Frontend workspace |
| `docs` | Backend documentation and verification report |

## Install and prepare PostgreSQL

```powershell
pnpm install --frozen-lockfile
Copy-Item apps/api/.env.example apps/api/.env
```

Copy the example only when setting up a new local environment. Keep `apps/api/.env` out of Git. Start PostgreSQL locally on **port 5433** and create two databases with the same local application role as owner. For example, connect to the `postgres` maintenance database using `psql -h 127.0.0.1 -p 5433 -U postgres -d postgres`, then run the following for a new install. If the role already exists, use it as the owner instead of recreating it.

```sql
CREATE ROLE ticket_app LOGIN;
\password ticket_app
CREATE DATABASE event_ticket_booking OWNER ticket_app;
CREATE DATABASE event_ticket_booking_test OWNER ticket_app;
```

Use `public` in both databases. The test role must be able to apply migrations and create disposable schemas for integration tests. Use a separate test database because E2E tests write and clean up fixtures.

## Configure the environment

Use [the example environment file](../apps/api/.env.example) as the template. Replace `USER` and `PASSWORD` with your local credentials and percent-encode reserved URL characters in the credentials. The URLs below use placeholders.

```dotenv
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5433/event_ticket_booking?schema=public"
TEST_DATABASE_URL="postgresql://USER:PASSWORD@localhost:5433/event_ticket_booking_test?schema=public"
```

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | Application database and Prisma CLI destination outside test mode. Use the development database for local setup. |
| `TEST_DATABASE_URL` | Required for database-backed tests and test-mode Prisma commands. Only the local test database on port `5433` and schema `public` is accepted. |
| `JWT_SECRET` | Required signing secret with at least 32 UTF-8 bytes after trimming. Generate and store a fresh value privately, for example with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. |
| `JWT_EXPIRES_IN_SECONDS` | Required positive integer. The example sets `900` (15 minutes). |
| `AUTH_LOGIN_RATE_LIMIT`, `AUTH_REGISTER_RATE_LIMIT`, `AUTH_RATE_LIMIT_WINDOW_SECONDS` | Positive integers. Defaults are 5 login attempts, 3 registration attempts, and a 60-second window. |
| `CORS_ALLOWED_ORIGINS` | Comma-separated HTTP(S) origins without paths. The local example allows `http://localhost:5173`. Supply the deployed frontend origin in production. |
| `CORS_ALLOW_CREDENTIALS` | `true` or `false`. Defaults to `false`. Bearer authentication uses the `Authorization` header. |
| `PORT` | Optional process environment variable for the API listener. Defaults to `3000`. |

The rate limiter uses the direct socket peer address and keeps separate login and registration counters. The assessment and versioned aliases share their respective counters. Forwarded IP headers are ignored. This policy is per process for a single application instance. Distributed enforcement requires shared counter storage. Behind a proxy, requests from the same proxy peer share its budget.

## Generate the client and apply migrations

In a regular development shell, with `NODE_ENV` unset or set to `development`, run the following. The first migration command targets `event_ticket_booking` through `DATABASE_URL`.

```powershell
pnpm --filter api exec prisma generate
pnpm --filter api exec prisma migrate deploy
```

Use a separate PowerShell session for the test database. `NODE_ENV=test` enables validation of `TEST_DATABASE_URL` and verifies the connected test database before deploying migrations.

```powershell
$env:NODE_ENV = 'test'
pnpm --filter api exec prisma migrate deploy
pnpm --filter api exec prisma migrate status
pnpm --filter api exec prisma validate
```

Close the test shell when finished or remove its `NODE_ENV` setting before running the development server or admin bootstrap. The three [committed migrations](../apps/api/prisma/migrations) are the setup source. A routine install uses `migrate deploy` against an existing, empty database.

## Run the API

```powershell
pnpm dev:api
```

Open `http://localhost:3000/` for the public `Hello World!` response. Use the [API reference](backend-api.md) for JSON requests and roles.

For a production build, provide the process with `NODE_ENV=production`, the deployment database URL, JWT settings and an explicit CORS origin allowlist. Apply the committed migrations to the intended deployment database before starting the server.

```powershell
pnpm --filter api build
pnpm --filter api start:prod
```

## Create the first local administrator

Public registration always assigns `USER`. Use the local CLI after migrating the development database. The CLI requires `--confirm`, reads JSON from stdin, and accepts a loopback PostgreSQL connection to `event_ticket_booking` on port `5433` with schema `public`. Run it with `NODE_ENV` unset or set to `development`. Production use is rejected. The test-only path requires a disposable bootstrap schema.

```powershell
$adminEmail = 'admin@example.invalid'
$adminPassword = Read-Host 'New administrator password' -AsSecureString
try {
  @{
    name = 'Local Administrator'
    email = $adminEmail
    password = [System.Net.NetworkCredential]::new('', $adminPassword).Password
  } | ConvertTo-Json -Compress | pnpm --filter api bootstrap:admin --confirm
} finally {
  $adminPassword.Dispose()
}
```

If you use Windows Command Prompt, run these commands from the repository root. PowerShell prompts for the credentials locally and uses UTF-8 to send JSON directly to the existing CLI.

```cmd
powershell.exe -NoProfile -Command "$env:NODE_ENV='development'; Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue; $OutputEncoding=[System.Text.UTF8Encoding]::new($false); $name=Read-Host 'Administrator name'; $email=Read-Host 'Unused administrator email'; $password=Read-Host 'Administrator password' -AsSecureString; try { @{name=$name;email=$email;password=[System.Net.NetworkCredential]::new('',$password).Password} | ConvertTo-Json -Compress | pnpm --filter api bootstrap:admin --confirm; exit $LASTEXITCODE } finally { $password.Dispose() }"
```

Choose an unused email and a password of at least 8 characters and at most 72 UTF-8 bytes. Keep the password out of command arguments, shell history and files. The command checks the connected database, takes a table lock inside a transaction, and refuses to create a user if an administrator already exists or the email is occupied. Start the development API against the same local database.

To check both roles, use two separate browser profiles or a normal window and a private window. Register a customer at `http://localhost:5173/register`, then sign in at `http://localhost:5173/login`. In the other session, sign in at `http://localhost:5173/admin/login` with the account created by the CLI. The customer should see the customer dashboard, and the administrator should see the Admin Portal. Each browser session restores a valid JWT after refresh by checking the profile endpoint. Explicit logout clears the stored token.

If ports 3000 and 5173 are already serving an integration environment, leave those processes running and use separate development listeners. In one fresh Command Prompt at the repository root, run:

```cmd
set "NODE_ENV=development"
set "DATABASE_URL="
set "PORT=3002"
set "CORS_ALLOWED_ORIGINS=http://localhost:5174"
pnpm dev:api
```

In a second Command Prompt at the repository root, run:

```cmd
set "VITE_API_BASE_URL=http://localhost:3002"
pnpm dev:web --host localhost --port 5174 --strictPort --bypass-lock
```

Use port 5174 for the customer and admin pages in this setup.

## Verify the backend

```powershell
pnpm test --runInBand
pnpm test:e2e --runInBand
pnpm test:cov --runInBand
pnpm --filter api lint
pnpm --filter api exec tsc --noEmit --incremental false
```

Unit tests use mocked database behavior. E2E needs a migrated test database and Jest's `test` environment. `pnpm test:watch` is also available for unit tests. The generated unit coverage report is at `apps/api/coverage/lcov-report/index.html`. See the [verified test report](backend-test-report.md) for measured results and the [architecture notes](backend-architecture.md) for both test database safety checks.
