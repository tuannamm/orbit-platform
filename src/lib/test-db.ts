import crypto from "node:crypto";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

export function assertLocalTestDatabaseUrl(raw = process.env.TEST_DATABASE_URL): URL {
  if (!raw) throw Error("TEST_DATABASE_URL is required");
  const parsed = new URL(raw);
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) ||
    parsed.search ||
    parsed.hash
  ) {
    throw Error("TEST_DATABASE_URL must be local without query parameters");
  }
  return parsed;
}

export async function createIsolatedTestDatabase(prefix: string) {
  const baseUrl = assertLocalTestDatabaseUrl();
  const safePrefix = prefix.replace(/[^a-z0-9_]/gi, "_").toLowerCase().slice(0, 24) || "suite";
  const dbName = `orbit_test_${safePrefix}_${process.pid}_${crypto.randomBytes(4).toString("hex")}`;
  const admin = new pg.Client({ connectionString: baseUrl.href });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }

  const isolatedUrl = new URL(baseUrl.href);
  isolatedUrl.pathname = `/${dbName}`;

  const drop = async () => {
    const cleaner = new pg.Client({ connectionString: baseUrl.href });
    await cleaner.connect();
    try {
      await cleaner.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    } finally {
      await cleaner.end();
    }
  };

  const migClient = new pg.Client({ connectionString: isolatedUrl.href });
  await migClient.connect();
  try {
    await migrate(drizzle(migClient), { migrationsFolder: path.resolve("drizzle") });
  } catch (error) {
    await migClient.end().catch(() => {});
    await drop().catch(() => {});
    throw error;
  }
  await migClient.end();

  return { databaseUrl: isolatedUrl.href, dbName, drop };
}
