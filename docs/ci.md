# GitHub Actions CI and production deployments

The frozen TicketFlow release, test totals, and production checks are recorded in the [final verification report](submission-verification.md).

The [CI workflow](../.github/workflows/ci.yml) runs on branch pushes, pull requests targeting `main`, and manual dispatch. It uses Node.js 24.21.0, the pnpm version pinned in the root `package.json`, and a frozen lockfile. The **CI required** job succeeds when both mandatory jobs pass.

| Job | Verification |
| --- | --- |
| Backend | Generate Prisma Client, verify PostgreSQL identity, validate the Prisma schema, apply committed migrations, run lint and TypeScript, run Jest unit and PostgreSQL E2E suites in band, and build the API. |
| Frontend | Run ESLint, TypeScript, the complete Vitest suite, and the production build. The build uses a loopback API origin for CI verification. |

The [workflow file](../.github/workflows/ci.yml) lists the exact commands. The backend job starts a disposable PostgreSQL 17 container on a GitHub-hosted Linux runner. Host networking and explicit server settings bind PostgreSQL to `127.0.0.1:5433`. A read-only query checks the server address, server port, database `event_ticket_booking_test`, and schema `public` before migrations run. The repository's existing Prisma and E2E guards repeat those checks. Database credentials and the JWT signing secret are generated for each job. The default `DATABASE_URL` points to an unusable loopback address, and the guarded test path uses the verified `TEST_DATABASE_URL`.

The real Chrome suites are part of separate local release acceptance. Their Windows runner discovers the local API process through `netstat.exe` and matches its PostgreSQL sockets to the isolated integration database before any fixture writes. See the [local Chrome integration plan](integration-test-plan.md) for setup. The hosted workflow covers the PostgreSQL-backed API and mocked frontend suites.

## Production deployment

**Deploy production** runs only for a push to `main` after **CI required** succeeds and the repository variable `PRODUCTION_DEPLOY_ENABLED` is set to `true`. Pull requests, feature branches, manual dispatches, and failed CI cannot run the job. The job uses the checked commit SHA for the Render hook and Vercel artifact, and checks that the SHA is still the tip of `main` immediately before contacting each provider.

The Render hook queues an exact commit for the existing backend service. Render keeps its current build, start, health, and runtime environment settings. The Vercel job builds the existing frontend with `VITE_API_BASE_URL=https://incubyte-ticket-booking-api.onrender.com` and publishes the static Build Output API artifact to the existing project. Its filesystem-first route serves real assets and falls back to `index.html` for browser routes such as `/admin/login`. A missing file under `/assets/` still returns 404. Changes to the API origin must be reflected in both this workflow and the Vercel production setting used for any manual source builds.

### One-time setup

1. In **Render → incubyte-ticket-booking-api → Settings → Build & Deploy**, keep **Branch** set to `main` and set **Auto-Deploy** to **Off**. Copy the service’s **Deploy Hook** privately from Settings. Keep the existing start/build commands and leave the pre-deploy command empty.
2. In **Vercel → incubyte-ticket-booking → Settings → Git**, disconnect the connected Git repository. In **Settings → Build and Deployment → Root Directory**, clear the field so Vercel uses the project root. The prebuilt upload contains the compiled frontend at the artifact root and does not contain the source tree’s `apps/web` directory. Keep the existing project, production domain, and environment settings. Remove any Vercel deploy hooks or other automation that can publish to production. Use **Settings → General** for the **Project ID**, **account/team Settings → General** for the **ID**, and **Account Settings → Tokens** to create a token scoped to the project’s owning account or team. This workflow does not provision Git-driven previews.
3. In **GitHub → repository Settings → Environments**, create or open `production`. Under **Deployment branches and tags**, choose **Selected branches and tags**, then add **Branch** `main`. In a branch protection rule for `main`, configure **CI required** as a pre-merge status check. The deployment job also checks that gate independently. Add the following as **environment secrets** in `production`, rather than as repository variables.

| Secret | Value |
| --- | --- |
| `RENDER_DEPLOY_HOOK_URL` | The full hook URL for the existing Render service. |
| `VERCEL_TOKEN` | The token for the account or team that owns the existing Vercel project. |
| `VERCEL_ORG_ID` | The owning account or team ID. |
| `VERCEL_PROJECT_ID` | The existing frontend project ID. |

4. Once both native deployment paths are disconnected or off and the GitHub environment is ready, go to **GitHub → repository Settings → Secrets and variables → Actions → Variables**. Create the **repository variable** `PRODUCTION_DEPLOY_ENABLED` with value `true`. Merge the verified change into `main` to start the first gated run. If the change is already on `main`, rerun **all jobs** of the latest CI run triggered by a push to the current tip of `main`.
5. In GitHub Actions, confirm **Backend**, **Frontend**, **CI required**, and **Deploy production** succeeded for that same SHA. Render’s hook response only means it accepted the request. Check the Render **Events** page for the same commit marked live, and Vercel **Deployments** for a **Ready** production deployment with the matching `releaseCommit` metadata. Verify the [API health endpoint](https://incubyte-ticket-booking-api.onrender.com/) and open and refresh [Admin Login](https://incubyte-ticket-booking.vercel.app/admin/login) and [My Bookings](https://incubyte-ticket-booking.vercel.app/bookings) directly.

### Operational limits

- Render and Vercel releases are separate operations. One can succeed while the other fails. Set `PRODUCTION_DEPLOY_ENABLED` to `false` to pause new automatic releases, and check provider dashboards before retrying. An already-started hosting deployment can continue.
- The deployment job has no database credentials and never runs production migrations or provisions data. Apply any future production migrations separately through the reviewed operator procedure before releasing code that requires them.
- Keep the production JWT signing secret in Render. If a previous secret was exposed or rotation cannot be confirmed, generate a new independent value privately with `openssl rand -hex 32`, replace `JWT_SECRET` in Render, and save with a redeploy of the currently verified version. Existing sessions will need to sign in again.

[Render deploy hooks](https://render.com/docs/deploy-hooks) · [Vercel Build Output API](https://vercel.com/docs/build-output-api/configuration) · [Vercel CLI deployments](https://vercel.com/docs/cli/deploy) · [GitHub deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
