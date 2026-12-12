
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { loadEnvFile } from "node:process";
import { defineConfig, env } from "prisma/config";
import {
  connectVerifiedTestDatabase,
  disconnectTestDatabase,
} from "./src/prisma/test-database-identity";
import { loadTestDatabaseUrl } from "./src/prisma/test-database-url";

if (existsSync(".env")) {
  loadEnvFile();
}
export default async function loadPrismaConfig() {
  if (process.env.NODE_ENV === "test") {
    const testUrl = loadTestDatabaseUrl();
    const { PrismaClient }: typeof import("@prisma/client") =
      createRequire(__filename)("@prisma/client");
    const db = new PrismaClient({ datasourceUrl: testUrl, log: [] });
    const address = await connectVerifiedTestDatabase(db);
    await disconnectTestDatabase(db);

    // The schema engine opens its own connection. Use the address just verified,
    // and keep schema.prisma's DATABASE_URL on that exact target as well.
    const verifiedUrl = new URL(testUrl);
    verifiedUrl.hostname = address === "::1" ? "[::1]" : address;
    process.env.DATABASE_URL = verifiedUrl.href;
  }

  return defineConfig({
    schema: "prisma/schema.prisma",
    migrations: {
      path: "prisma/migrations",
    },
    engine: "classic",
    datasource: {
      url: env("DATABASE_URL"),
    },
  });
}
