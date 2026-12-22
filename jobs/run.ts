import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { deleteInactiveAccounts } from "@/application/accounts";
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
    let failed = 0;
    const code = await withDatabase(async (db) => {
      const deleted = await deleteInactiveAccounts({
        store: createPostgresAccountStore(db),
        proofSubject,
        inactive: (limit, skip) => inactiveUsers(db, INACTIVE_ACCOUNT_MS / 86_400_000, limit, skip),
        onFailure: (error) => {
          failed += 1;
          // The reason only: the query's parameters would name the account.
          process.stderr.write(`An account couldn't be deleted: ${rootCause(error)}\n`);
        },
      });
      process.stdout.write(`Deleted ${deleted} inactive accounts; ${failed} failed (retried next run).\n`);
    });
    return failed > 0 ? 1 : code;
  }
  process.stderr.write(`Unknown job: ${job}\n\n${USAGE}\n`);
  return 1;
}

/** Drizzle wraps the database's own error; the reason is the innermost `cause`. */
function rootCause(error: unknown): string {
  let current = error;
  while (current instanceof Error && current.cause) current = current.cause;
  return current instanceof Error ? current.message : String(current);
}

main(process.argv[2]).then(
  (code) => process.exit(code),
  (error: unknown) => {
    process.stderr.write(`${rootCause(error)}\n`);
    process.exit(1);
  },
);
