# Incubyte Event Booking - automated setup
# Run this script from the root of the EMPTY cloned repository:
#   powershell -ExecutionPolicy Bypass -File .\setup-incubyte.ps1

$ErrorActionPreference = "Stop"

function Invoke-Checked {
    param(
        [Parameter(Mandatory = $true)][string]$Command,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )
    Write-Host "`n> $Command $($Arguments -join ' ')" -ForegroundColor Cyan
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed with exit code $LASTEXITCODE`: $Command $($Arguments -join ' ')"
    }
}

function Write-Utf8File {
    param([string]$Path, [string]$Content)
    $parent = Split-Path -Parent $Path
    if ($parent -and !(Test-Path $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    Set-Content -Path $Path -Value $Content -Encoding utf8
}

Write-Host "`n=== Incubyte Event Booking setup ===" -ForegroundColor Green

# Ensure the script is run from the repository root.
if (!(Test-Path ".git")) {
    throw "No .git directory found. Open PowerShell in the root of your cloned repository and run this script again."
}
if ((Test-Path "apps/api") -or (Test-Path "apps/web")) {
    throw "apps/api or apps/web already exists. This script is intended for an empty repository and will not overwrite existing work."
}

# Check required local tools.
foreach ($tool in @("node", "pnpm", "git")) {
    if (!(Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool is not installed or is not available on PATH. Install it, reopen PowerShell, and rerun this script."
    }
}

$nodeVersion = (& node --version).Trim()
$pnpmVersion = (& pnpm --version).Trim()
Write-Host "Node: $nodeVersion | pnpm: $pnpmVersion" -ForegroundColor Gray

$nodeMajor = [int]($nodeVersion.TrimStart("v").Split(".")[0])
if ($nodeMajor -lt 20) {
    throw "Node.js 20 or newer is required. Detected $nodeVersion."
}

# Create workspace structure and root package configuration.
New-Item -ItemType Directory -Force -Path "apps", "prompts", "docs" | Out-Null

Write-Utf8File "pnpm-workspace.yaml" @'
packages:
  - "apps/*"
'@

Write-Utf8File "package.json" @'
{
  "name": "incubyte-event-booking",
  "version": "1.0.0",
  "private": true,
  "packageManager": "pnpm@10.34.5",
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

Write-Utf8File ".gitignore" @'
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

Write-Utf8File "README.md" @'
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
'@

# Generate NestJS application.
New-Item -ItemType Directory -Force -Path "apps" | Out-Null
Push-Location "apps"
try {
    Invoke-Checked "pnpm" @("dlx", "@nestjs/cli", "new", "api", "--package-manager", "pnpm", "--skip-git", "--strict")
}
finally {
    Pop-Location
}

# Generate React + TypeScript application using Vite.
Invoke-Checked "pnpm" @("create", "vite", "apps/web", "--template", "react-ts")

# Install Tailwind CSS v4 Vite integration.
Invoke-Checked "pnpm" @("--filter", "web", "add", "tailwindcss", "@tailwindcss/vite")

Write-Utf8File "apps/web/vite.config.ts" @'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
})
'@

Write-Utf8File "apps/web/src/index.css" @'
@import "tailwindcss";
'@

# Install backend test and Prisma dependencies.
Invoke-Checked "pnpm" @("--filter", "api", "add", "-D", "supertest", "@types/supertest")
Invoke-Checked "pnpm" @("--filter", "api", "add", "@prisma/client@6.19.0")
Invoke-Checked "pnpm" @("--filter", "api", "add", "-D", "prisma@6.19.0")

# Initialize Prisma only if the CLI has not already created its files.
if (!(Test-Path "apps/api/prisma/schema.prisma")) {
    Invoke-Checked "pnpm" @("--filter", "api", "exec", "prisma", "init", "--datasource-provider", "postgresql")
}

Write-Utf8File "apps/api/prisma/schema.prisma" @'
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
'@

# Configure scripts without replacing the rest of the NestJS package manifest.
$apiPackagePath = "apps/api/package.json"
$apiPackage = Get-Content $apiPackagePath -Raw | ConvertFrom-Json
$apiPackage.scripts.test = "jest"
$apiPackage.scripts."test:watch" = "jest --watch"
$apiPackage.scripts."test:cov" = "jest --coverage"
$apiPackage.scripts."test:e2e" = "jest --config ./test/jest-e2e.json"
$apiPackage | ConvertTo-Json -Depth 100 | Set-Content $apiPackagePath -Encoding utf8

# Add a minimal, real Jest smoke test so the test environment can be verified.
Write-Utf8File "apps/api/src/setup.smoke.spec.ts" @'
describe('TDD test environment', () => {
  it('runs Jest successfully', () => {
    expect(1 + 1).toBe(2)
  })
})
'@

# Add an environment template. Do not commit the real .env file.
Write-Utf8File "apps/api/.env.example" @'
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/event_booking?schema=public"
'@

if (!(Test-Path "apps/api/.env")) {
    Copy-Item "apps/api/.env.example" "apps/api/.env"
}

# Final workspace install and checks.
Invoke-Checked "pnpm" @("install")
Invoke-Checked "pnpm" @("--filter", "api", "test", "--", "--runInBand")
Invoke-Checked "pnpm" @("--filter", "api", "build")
Invoke-Checked "pnpm" @("--filter", "web", "build")

Write-Host "`n=== Setup completed ===" -ForegroundColor Green
Write-Host "Created NestJS + Jest/Supertest, React + Tailwind, Prisma and pnpm workspace."
Write-Host "No Docker configuration was added."
Write-Host "`nManual steps remaining:"
Write-Host "1. Ensure local PostgreSQL is installed and its service is running."
Write-Host "2. Create database 'event_booking' in PostgreSQL."
Write-Host "3. Edit apps/api/.env and set your actual PostgreSQL password."
Write-Host "4. Once the Prisma models are added, run: pnpm --filter api exec prisma migrate dev --name init"
Write-Host "5. Review git status; do not commit until you have verified the generated files."
