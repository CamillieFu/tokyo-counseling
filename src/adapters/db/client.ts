import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "@/adapters/db/schema";

export function connectDatabase(url: string) {
  const pool = new Pool({ connectionString: url, max: 10 });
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
