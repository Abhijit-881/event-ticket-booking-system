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

### Create the first local administrator

Use this procedure only for local development. Do not run it in production.

1. Configure `apps/api/.env` from `apps/api/.env.example`. Set `DATABASE_URL` to the local `event_ticket_booking` database on port `5433` using the `public` schema. Set `JWT_SECRET` for login.
2. Apply the existing migrations from the repository root with `pnpm --filter api exec prisma migrate deploy`.
3. In PowerShell 7, read the password with a hidden prompt and pipe the JSON directly into the command. Replace the example name and email with your own values.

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

   Keep the password out of command arguments, shell history, and files. If an administrator already exists or the email is occupied, the command exits with an error and leaves the accounts intact.

4. Start the API with `pnpm dev:api`. Send the same email and password as JSON to `POST /api/auth/login` (or `POST /api/v1/auth/login`). Confirm the response reports role `ADMIN`.

## Tests
- `pnpm test`
- `pnpm test:watch`
- `pnpm test:cov`
- `pnpm test:e2e`

## My AI Usage
This section must be completed accurately before submission. List the AI tools actually used, describe how they were used, and reflect on how their suggestions were reviewed, tested, modified, and validated. Preserve the complete, unedited AI conversation exports in the `prompts/` directory as required by the assessment.
