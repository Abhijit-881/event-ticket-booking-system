# GitHub Actions CI

The [CI workflow](../.github/workflows/ci.yml) runs on branch pushes, pull requests targeting `main`, and manual dispatch. It uses Node.js 24.21.0, the pnpm version pinned in the root `package.json`, and a frozen lockfile. The **CI required** job succeeds when both mandatory jobs pass.

| Job | Verification |
| --- | --- |
| Backend | Generate Prisma Client, verify PostgreSQL identity, validate the Prisma schema, apply committed migrations, run lint and TypeScript, run Jest unit and PostgreSQL E2E suites in band, and build the API. |
| Frontend | Run ESLint, TypeScript, the complete Vitest suite, and the production build. The build uses a loopback API origin for CI verification. |

The [workflow file](../.github/workflows/ci.yml) lists the exact commands. The backend job starts a disposable PostgreSQL 17 container on a GitHub-hosted Linux runner. Host networking and explicit server settings bind PostgreSQL to `127.0.0.1:5433`. A read-only query checks the server address, server port, database `event_ticket_booking_test`, and schema `public` before migrations run. The repository's existing Prisma and E2E guards repeat those checks. Database credentials and the JWT signing secret are generated for each job. The default `DATABASE_URL` points to an unusable loopback address, and the guarded test path uses the verified `TEST_DATABASE_URL`.

The real Chrome suites are part of separate local release acceptance. Their Windows runner discovers the local API process through `netstat.exe` and matches its PostgreSQL sockets to the isolated integration database before any fixture writes. See the [local Chrome integration plan](integration-test-plan.md) for setup. The hosted workflow covers the PostgreSQL-backed API and mocked frontend suites. Production deployment remains a separate phase.
