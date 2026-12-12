
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { defineConfig, env } from "prisma/config";
import { loadTestDatabaseUrl } from "./src/prisma/test-database-url";

if (existsSync(".env")) {
  loadEnvFile();
}
if (process.env.NODE_ENV === "test") {
  // Prisma also resolves DATABASE_URL directly from schema.prisma.
  process.env.DATABASE_URL = loadTestDatabaseUrl();
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  engine: "classic",
  datasource: {
    url: env("DATABASE_URL"),
  },
});
