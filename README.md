# Incubyte Event Ticket Booking System

An event ticket booking assessment with a browser interface for discovering events, booking and cancelling tickets, and managing events and seat capacity as an administrator.

## Stack
- Frontend: React, TypeScript, Vite, React Router, Tailwind CSS v4
- Backend: NestJS, TypeScript
- Database: PostgreSQL (local installation)
- ORM: Prisma
- Testing: Jest and Supertest for the backend, Vitest and React Testing Library for the frontend

## Backend documentation

- [Setup, configuration, and local admin bootstrap](docs/backend-setup.md)
- [API reference](docs/backend-api.md)
- [Architecture and database safety](docs/backend-architecture.md)
- [Backend test and migration verification report](docs/backend-test-report.md)

Use the setup guide to prepare PostgreSQL on port `5433`, configure the development and test databases, and apply the committed migrations. Start the backend with `pnpm dev:api`. The frontend workspace has a separate `pnpm dev:web` command.

## Frontend documentation

- [Frontend setup and workspace commands](apps/web/README.md)
- [Frontend architecture, routes, and workflows](docs/frontend-architecture.md)
- [Frontend test report and TDD evidence](docs/frontend-test-report.md)

The frontend implements registration and login, event listing and search, ticket purchase, booking history and cancellation, and administrator event and seat management. Start it with `pnpm dev:web` after following the frontend setup guide.

## Full-stack acceptance

The final local regression recorded **844 distinct passing tests** with zero failures or skips. This includes **190 backend unit tests**, **305 PostgreSQL E2E tests**, **309 frontend Vitest tests**, and **40 real Chrome integration tests**. The frontend unit and component tests use mocks. The live suites use the running API and an isolated PostgreSQL database.

- [Integration test plan and safe local setup](docs/integration-test-plan.md)
- [Final full-stack acceptance report](docs/integration-test-report.md)

The standalone backend and frontend reports above document earlier runs at their stated commits.

## Submission status

Deployment, CI/CD, application screenshots, final AI conversation exports, and final submission verification are pending.

## My AI Usage

Codex assisted with this backend documentation by checking package scripts, routes, validation rules, and database safeguards against the repository. The test report records the measured results from the previous backend verification run.

This section must be completed accurately before submission. List the AI tools actually used, describe how they were used, and reflect on how their suggestions were reviewed, tested, modified, and validated. Preserve the complete, unedited AI conversation exports in the `prompts/` directory as required by the assessment.
