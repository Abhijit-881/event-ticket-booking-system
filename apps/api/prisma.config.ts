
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

const schemaConfig = {
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
};

export default async function loadPrismaConfig() {
  if (process.env.NODE_ENV === "test") {
    const testUrl = loadTestDatabaseUrl();
    // Prevent the client and schema engine from starting with verbose tracing.
    process.env.DEBUG = "";
    process.env.RUST_LOG = "off";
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

    // The CLI can initialize its config logger before loading this file.
    // Let schema.prisma resolve DATABASE_URL without logging it via defineConfig.
    return defineConfig(schemaConfig);
  }

  return defineConfig({
    ...schemaConfig,
    engine: "classic",
    datasource: {
      url: env("DATABASE_URL"),
    },
  });
}
