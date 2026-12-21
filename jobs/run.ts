import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { createSubjectHasher } from "@/adapters/crypto/subject-hash";
import { connectDatabase, migrateDatabase, type Database } from "@/adapters/db/client";
import {
  createPostgresAccountStore,
  inactiveUsers,
  purgeSessions,
} from "@/adapters/db/postgres-account-store";
import { INACTIVE_ACCOUNT_MS, SESSION_IDLE_MS, SESSION_MAX_AGE_MS } from "@/core/accounts/sessions";

// Job entry (06 §1): `node jobs/run.mjs <job>`, the esbuild bundle of this file, run as a one-off
// container from the app's image (the scheduler locally, ECS RunTask in production). No HTTP endpoint.

const USAGE = `Usage: node jobs/run.mjs <job>

Jobs:
  migrate                Apply pending database migrations
  purge-spend-slots      Delete daily spend slots older than 7 days
  purge-sessions         Delete sessions past 30 days, or 7 days idle
  auto-delete-inactive   Delete accounts unused for a year, as "delete everything" does
                         (needs SUBJECT_HASH_KEY)

Each needs DATABASE_URL.`;

const here = dirname(fileURLToPath(import.meta.url));
/** Beside the bundle in the image; in the source tree when run with tsx. */
const migrationsFolder = [resolve(here, "migrations"), resolve(here, "../src/adapters/db/migrations")].find(
  (folder) => existsSync(folder),
);

function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is missing");
  return url;
}

async function withDatabase(work: (db: Database) => Promise<void>): Promise<number> {
  const { db, pool } = connectDatabase(databaseUrl());
  try {
    await work(db);
    return 0;
  } finally {
    await pool.end();
  }
}

async function main(job: string | undefined): Promise<number> {
  if (job === undefined || job === "--help") {
    process.stdout.write(`${USAGE}\n`);
    return job === undefined ? 1 : 0;
  }
  if (job === "migrate") {
    if (!migrationsFolder) throw new Error("No migrations folder found");
    await migrateDatabase(databaseUrl(), migrationsFolder);
    process.stdout.write("Migrations applied.\n");
    return 0;
  }
  if (job === "purge-spend-slots") {
    return withDatabase(async (db) => {
      const { rowCount } = await db.execute(sql`DELETE FROM spend_slots WHERE day < current_date - 7`);
      process.stdout.write(`Deleted ${rowCount ?? 0} spend slots.\n`);
    });
  }
  if (job === "purge-sessions") {
    return withDatabase(async (db) => {
      const days = (ms: number) => ms / 86_400_000;
      const deleted = await purgeSessions(db, days(SESSION_MAX_AGE_MS), days(SESSION_IDLE_MS));
      process.stdout.write(`Deleted ${deleted} sessions.\n`);
    });
  }
  if (job === "auto-delete-inactive") {
    const key = process.env.SUBJECT_HASH_KEY;
    if (!key) throw new Error("SUBJECT_HASH_KEY is missing");
    const proofSubject = createSubjectHasher(Buffer.from(key, "base64"));
    return withDatabase(async (db) => {
      const store = createPostgresAccountStore(db);
      let deleted = 0;
      // In batches, each account in its own transaction: safe to stop and run again.
      for (;;) {
        const batch = await inactiveUsers(db, INACTIVE_ACCOUNT_MS / 86_400_000, 500);
        for (const userId of batch) await store.deleteEverything(userId, proofSubject);
        deleted += batch.length;
        if (batch.length < 500) break;
      }
      process.stdout.write(`Deleted ${deleted} inactive accounts.\n`);
    });
  }
  process.stderr.write(`Unknown job: ${job}\n\n${USAGE}\n`);
  return 1;
}

main(process.argv[2]).then(
  (code) => process.exit(code),
  (error: unknown) => {
    // Drizzle wraps the database's own error; the reason is in `cause`.
    const reasons: string[] = [];
    for (
      let current: unknown = error;
      current;
      current = current instanceof Error ? current.cause : undefined
    )
      reasons.push(current instanceof Error ? current.message : String(current));
    process.stderr.write(`${reasons.join("\n  caused by: ")}\n`);
    process.exit(1);
  },
);
