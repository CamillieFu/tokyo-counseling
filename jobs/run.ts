import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { connectDatabase, migrateDatabase } from "@/adapters/db/client";

// Job entry (06 §1): `node jobs/run.mjs <job>`, the esbuild bundle of this file, run as a one-off
// container from the app's image (the scheduler locally, ECS RunTask in production). No HTTP endpoint.

const USAGE = `Usage: node jobs/run.mjs <job>

Jobs:
  migrate             Apply pending database migrations
  purge-spend-slots   Delete daily spend slots older than 7 days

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
    const { db, pool } = connectDatabase(databaseUrl());
    try {
      const { rowCount } = await db.execute(sql`DELETE FROM spend_slots WHERE day < current_date - 7`);
      process.stdout.write(`Deleted ${rowCount ?? 0} spend slots.\n`);
    } finally {
      await pool.end();
    }
    return 0;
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
