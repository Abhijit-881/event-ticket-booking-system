# Incubyte Event Ticket Booking System

Full-stack event ticket booking assessment.

## Stack
- Frontend: React, TypeScript, Tailwind CSS
- Backend: NestJS, TypeScript
- Database: PostgreSQL (local installation)
- ORM: Prisma
- Testing: Jest and Supertest

## Local development
1. Install Node.js and pnpm.
2. Install and start PostgreSQL locally.
3. Configure `apps/api/.env` using `apps/api/.env.example`.
4. Run `pnpm install`.
5. Run `pnpm --filter api exec prisma migrate dev --name init` after the Prisma schema is ready.
6. Start the API with `pnpm dev:api`.
7. Start the frontend with `pnpm dev:web`.

## Tests
- `pnpm test`
- `pnpm test:watch`
- `pnpm test:cov`
- `pnpm test:e2e`

## My AI Usage
This section must be completed accurately before submission. List the AI tools actually used, describe how they were used, and reflect on how their suggestions were reviewed, tested, modified, and validated. Preserve the complete, unedited AI conversation exports in the `prompts/` directory as required by the assessment.
