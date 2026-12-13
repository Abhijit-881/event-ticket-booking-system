# Incubyte Event Ticket Booking System

[![CI](https://github.com/Abhijit-881/event-ticket-booking-system/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Abhijit-881/event-ticket-booking-system/actions/workflows/ci.yml)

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

The frontend includes separate customer and administrator navigation, personalized dashboards, event discovery and booking, booking history, account profiles, and event and seat management. Start it with `pnpm dev:web` after following the frontend setup guide.

### Interface preview

| Customer dashboard | Administrator event management |
| --- | --- |
| [![Customer dashboard](docs/screenshots/customer-dashboard-desktop.png)](docs/screenshots/customer-dashboard-desktop.png) | [![Manage events](docs/screenshots/manage-events-desktop.png)](docs/screenshots/manage-events-desktop.png) |

[View the desktop and mobile gallery](docs/premium-redesign.md).

| Eventora customer sign-in | Eventora administrator sign-in |
| --- | --- |
| [Desktop screenshot](docs/screenshots/login-desktop.png) · [Mobile screenshot](docs/screenshots/login-mobile.png) | [Desktop screenshot](docs/screenshots/admin-login-desktop.png) · [Mobile screenshot](docs/screenshots/admin-login-mobile.png) |

## Full-stack acceptance

The Phase 7 baseline recorded **844 passing tests**. See the [redesign verification](docs/premium-redesign.md) for the current release candidate.

- [Integration test plan and safe local setup](docs/integration-test-plan.md)
- [Final full-stack acceptance report](docs/integration-test-report.md)
- [GitHub Actions CI and database isolation](docs/ci.md)

The standalone backend and frontend reports above document earlier runs at their stated commits.

## Submission status

Production deployment, final AI conversation exports, and final submission verification are pending.

## My AI Usage

Codex assisted with this backend documentation by checking package scripts, routes, validation rules, and database safeguards against the repository. The test report records the measured results from the previous backend verification run.

Claude produced the Eventora holographic login design handoff, including the split-screen concept, Sora typography, holographic ticket illustration, gradient and shine treatments, and JSX, CSS and preview references. Codex adapted that visual design into the existing TypeScript login page, kept the working authentication and role flows, and verified the result with keyboard tests and browser checks.

This section must be completed accurately before submission. List the AI tools actually used, describe how they were used, and reflect on how their suggestions were reviewed, tested, modified, and validated. Preserve the complete, unedited AI conversation exports in the `prompts/` directory as required by the assessment.
