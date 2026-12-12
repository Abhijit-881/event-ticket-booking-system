# Incubyte Event Ticket Booking System

An event ticket booking assessment. The backend provides user registration and login, event management, ticket booking and cancellation, and administrator seat management.

## Stack
- Frontend: React, TypeScript, Tailwind CSS
- Backend: NestJS, TypeScript
- Database: PostgreSQL (local installation)
- ORM: Prisma
- Testing: Jest and Supertest

## Backend documentation

- [Setup, configuration, and local admin bootstrap](docs/backend-setup.md)
- [API reference](docs/backend-api.md)
- [Architecture and database safety](docs/backend-architecture.md)
- [Backend test and migration verification report](docs/backend-test-report.md)

Use the setup guide to prepare PostgreSQL on port `5433`, configure the development and test databases, and apply the committed migrations. Start the backend with `pnpm dev:api`. The frontend workspace has a separate `pnpm dev:web` command.

## Submission status

Frontend documentation, application screenshots, final AI conversation exports, and final submission verification are pending.

## My AI Usage

Codex assisted with this backend documentation by checking package scripts, routes, validation rules, and database safeguards against the repository. The test report records the measured results from the previous backend verification run.

This section must be completed accurately before submission. List the AI tools actually used, describe how they were used, and reflect on how their suggestions were reviewed, tested, modified, and validated. Preserve the complete, unedited AI conversation exports in the `prompts/` directory as required by the assessment.
