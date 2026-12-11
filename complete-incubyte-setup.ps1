# Complete the interrupted Incubyte setup without recreating existing apps/files.
# Run from the root of the cloned repository:
#   powershell -ExecutionPolicy Bypass -File .\complete-incubyte-setup.ps1

$ErrorActionPreference = "Stop"

function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)
    Write-Host "`n> $Command $($Arguments -join ' ')" -ForegroundColor Cyan
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed ($LASTEXITCODE): $Command $($Arguments -join ' ')"
    }
}

function Write-IfMissing {
    param([string]$Path, [string]$Content)
    if (!(Test-Path $Path)) {
        $parent = Split-Path -Parent $Path
        if ($parent -and !(Test-Path $parent)) {
            New-Item -ItemType Directory -Path $parent -Force | Out-Null
        }
        Set-Content -Path $Path -Value $Content -Encoding utf8
        Write-Host "Created: $Path" -ForegroundColor Green
    }
    else {
        Write-Host "Preserved existing file: $Path" -ForegroundColor DarkGray
    }
}

Write-Host "`n=== Completing Incubyte setup ===" -ForegroundColor Green

if (!(Test-Path ".git")) {
    throw "Run this script from the root of your cloned Git repository (the .git folder must be present)."
}
foreach ($tool in @("node", "pnpm", "git")) {
    if (!(Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool is missing from PATH. Install it, reopen PowerShell, and rerun this script."
    }
}
if (!(Test-Path "apps/api/package.json")) {
    throw "apps/api/package.json is missing. The NestJS scaffold did not finish. No existing files were changed. Share the apps/api folder listing so I can recover only the missing scaffold files safely."
}

# Root workspace files: create only when absent.
New-Item -ItemType Directory -Force -Path "apps", "prompts", "docs" | Out-Null

Write-IfMissing "pnpm-workspace.yaml" @'
packages:
  - "apps/*"
'@

Write-IfMissing "package.json" @'
{
  "name": "incubyte-event-booking",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev:api": "pnpm --filter api start:dev",
    "dev:web": "pnpm --filter web dev",
    "test": "pnpm --filter api test",
    "test:watch": "pnpm --filter api test:watch",
    "test:cov": "pnpm --filter api test:cov",
    "test:e2e": "pnpm --filter api test:e2e",
    "build": "pnpm -r build"
  }
}
'@

Write-IfMissing ".gitignore" @'
node_modules/
dist/
coverage/
.env
.env.*
!.env.example
*.log
.DS_Store
.vscode/
.idea/
'@

Write-IfMissing "README.md" @'
# Incubyte Event Ticket Booking System

## Stack
- Frontend: React, TypeScript, Tailwind CSS
- Backend: NestJS, TypeScript
- Database: Local PostgreSQL
- ORM: Prisma
- Testing: Jest and Supertest

## Local setup
1. Install Node.js, pnpm and PostgreSQL.
2. Create a PostgreSQL database named `event_booking`.
3. Configure `apps/api/.env` using `apps/api/.env.example`.
4. Run `pnpm install`.
5. Run `pnpm --filter api exec prisma migrate dev --name init` after the schema is defined.
6. Start the API with `pnpm dev:api` and frontend with `pnpm dev:web`.

## Tests
- `pnpm test`
- `pnpm test:watch`
- `pnpm test:cov`
- `pnpm test:e2e`

## My AI Usage
Complete this section accurately before submission. Identify the AI tools actually used, describe how they were used, and reflect on how their suggestions were reviewed, tested, modified and validated. Include complete, unedited AI conversation exports in `prompts/` as required by the assessment.
'@

# Generate frontend only if the directory/project is absent.
if (!(Test-Path "apps/web/package.json")) {
    if (Test-Path "apps/web") {
        $items = Get-ChildItem "apps/web" -Force
        if ($items.Count -gt 0) {
            throw "apps/web exists and is not empty but has no package.json. Preserving it; inspect the folder before proceeding."
        }
    }
    Invoke-Checked "pnpm" @("create", "vite", "apps/web", "--template", "react-ts")
}
else {
    Write-Host "React app already exists; skipping scaffold." -ForegroundColor Yellow
}

# Configure Tailwind only if the frontend exists.
if (!(Test-Path "apps/web/package.json")) {
    throw "React frontend was not created. Check the Vite command output."
}
Invoke-Checked "pnpm" @("--filter", "web", "add", "tailwindcss", "@tailwindcss/vite")

# Replace Vite config only if it is missing; preserve an existing config.
Write-IfMissing "apps/web/vite.config.ts" @'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
})
'@

# Vite template normally has src/index.css. Preserve it and append Tailwind import only if absent.
if (!(Test-Path "apps/web/src/index.css")) {
    Write-IfMissing "apps/web/src/index.css" '@import "tailwindcss";'
}
else {
    $css = Get-Content "apps/web/src/index.css" -Raw
    if ($css -notmatch '@import\s+["'']tailwindcss["'']') {
        Add-Content "apps/web/src/index.css" "`n@import `"tailwindcss`";"
        Write-Host "Added Tailwind import to apps/web/src/index.css" -ForegroundColor Green
    }
}

# Install backend test and Prisma dependencies (pnpm add is safe to rerun).
Invoke-Checked "pnpm" @("--filter", "api", "add", "-D", "supertest", "@types/supertest")
Invoke-Checked "pnpm" @("--filter", "api", "add", "@prisma/client@6.19.0")
Invoke-Checked "pnpm" @("--filter", "api", "add", "-D", "prisma@6.19.0")

# Initialize Prisma only when schema does not exist.
if (!(Test-Path "apps/api/prisma/schema.prisma")) {
    Invoke-Checked "pnpm" @("--filter", "api", "exec", "prisma", "init", "--datasource-provider", "postgresql")
}
else {
    Write-Host "Prisma schema already exists; preserving it." -ForegroundColor Yellow
}

# Add Prisma v6 datasource URL only if the generated schema doesn't already define one.
$schemaPath = "apps/api/prisma/schema.prisma"
if (Test-Path $schemaPath) {
    $schema = Get-Content $schemaPath -Raw
    if ($schema -notmatch 'url\s*=\s*env\("DATABASE_URL"\)') {
        if ($schema -match '(?s)datasource\s+\w+\s*\{') {
            $schema = [regex]::Replace($schema, '(datasource\s+\w+\s*\{)', '$1' + "`r`n  url = env(`"DATABASE_URL`")", 1)
            Set-Content $schemaPath $schema -Encoding utf8
        }
    }
}

# Merge test scripts into the existing Nest package.json; preserve all other scripts/dependencies.
$apiPackagePath = "apps/api/package.json"
$apiPackage = Get-Content $apiPackagePath -Raw | ConvertFrom-Json
if (!$apiPackage.scripts) {
    $apiPackage | Add-Member -MemberType NoteProperty -Name scripts -Value ([pscustomobject]@{})
}
$apiPackage.scripts.test = "jest"
$apiPackage.scripts."test:watch" = "jest --watch"
$apiPackage.scripts."test:cov" = "jest --coverage"
$apiPackage.scripts."test:e2e" = "jest --config ./test/jest-e2e.json"
$apiPackage | ConvertTo-Json -Depth 100 | Set-Content $apiPackagePath -Encoding utf8

# Add a simple Jest smoke test only if one does not already exist.
Write-IfMissing "apps/api/src/setup.smoke.spec.ts" @'
describe('TDD test environment', () => {
  it('runs Jest successfully', () => {
    expect(1 + 1).toBe(2)
  })
})
'@

Write-IfMissing "apps/api/.env.example" @'
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/event_booking?schema=public"
'@

if (!(Test-Path "apps/api/.env")) {
    Copy-Item "apps/api/.env.example" "apps/api/.env"
    Write-Host "Created apps/api/.env from template. Add your local PostgreSQL password." -ForegroundColor Yellow
}
else {
    Write-Host "Preserved existing apps/api/.env." -ForegroundColor DarkGray
}

# Install workspace dependencies and verify.
Invoke-Checked "pnpm" @("install")
Invoke-Checked "pnpm" @("--filter", "api", "test", "--", "--runInBand")
Invoke-Checked "pnpm" @("--filter", "api", "build")
Invoke-Checked "pnpm" @("--filter", "web", "build")

Write-Host "`n=== Setup completion checks passed ===" -ForegroundColor Green
Write-Host "No existing apps/api files were scaffolded again."
Write-Host "No Docker configuration was added."
Write-Host "`nManual steps:"
Write-Host "1. Ensure local PostgreSQL service is running."
Write-Host "2. Create database event_booking if it does not exist."
Write-Host "3. Set the real DATABASE_URL in apps/api/.env."
Write-Host "4. Do not run migrations until we have added the actual User/Event/Booking schema."
Write-Host "5. Review changes with: git status"
