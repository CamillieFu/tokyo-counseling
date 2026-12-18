import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "@/adapters/db/schema";

export function connectDatabase(url: string) {
  // Bounded waits: a hung database must fail a call (and count), never stall the spend lease.
  const pool = new Pool({
    connectionString: url,
    max: 10,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 5_000,
    query_timeout: 6_000,
  });
  return { db: drizzle(pool, { schema }), pool };
}

export type Database = ReturnType<typeof connectDatabase>["db"];

/** Applies every pending migration, in order; safe to run again (06 §1 `migrate`). */
export async function migrateDatabase(url: string, migrationsFolder: string): Promise<void> {
  const { db, pool } = connectDatabase(url);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}
