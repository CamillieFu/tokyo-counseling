import { resolve } from "node:path";
import { Client } from "pg";
import { migrateDatabase } from "@/adapters/db/client";

// The integration tests' database, prepared once for every test file (Vitest globalSetup): checked,
// marked local if allowed, and migrated. The tests empty its tables, so it must be a test database.

export const TEST_DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://hidamari:local-only@127.0.0.1:5432/hidamari";
const MIGRATIONS = resolve(import.meta.dirname, "migrations");

export default async function prepareTestDatabase(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname)) {
    throw new Error(`Integration tests empty their database; refusing to run against ${url.hostname}`);
  }
  const client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  try {
    const marked = await client.query("SELECT current_setting('hidamari.env', true) AS env");
    if (marked.rows[0]?.env !== "local") {
      // Only CI's throwaway service container is marked here, by explicit opt-in: a tunnel to a real
      // database on localhost must never have its test-sign-in guard switched off, or its tables emptied.
      if (process.env.HIDAMARI_INTEGRATION_DB !== "1") {
        throw new Error(
          "The test database isn't marked local (run the compose Postgres, or set HIDAMARI_INTEGRATION_DB=1 for a throwaway one)",
        );
      }
      await client.query(
        `ALTER DATABASE ${client.escapeIdentifier(client.database ?? "hidamari")} SET hidamari.env = 'local'`,
      );
    }
  } finally {
    await client.end();
  }
  await migrateDatabase(TEST_DATABASE_URL, MIGRATIONS);
}

export { MIGRATIONS };
