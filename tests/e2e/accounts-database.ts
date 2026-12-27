import { Client } from "pg";

// The accounts e2e run's database (07 slice 2b): checked, marked local and migrated by the integration
// tests' own setup (which refuses anything but a local, test-only database), then emptied of accounts,
// so the test sign-in always starts at the consent screen.

/** Set only where a throwaway Postgres runs for e2e (CI's service container, or one started by hand). */
export const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL;

export default async function prepareAccountsDatabase(): Promise<void> {
  if (!E2E_DATABASE_URL) return;
  process.env.DATABASE_URL = E2E_DATABASE_URL;
  const { default: prepareTestDatabase } = await import("../../src/adapters/db/test-database");
  await prepareTestDatabase();
  await emptyAccounts();
}

async function run(statement: string): Promise<void> {
  const client = new Client({ connectionString: E2E_DATABASE_URL });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

/** Every account and what hangs off it; consent proofs too, since they outlive the accounts by design. */
export const emptyAccounts = () => run("TRUNCATE users, consent_proofs CASCADE");

/** Ends every session, as the idle limit or "sign out everywhere" would, while the page still shows one. */
export const endSessions = () => run("DELETE FROM sessions");
