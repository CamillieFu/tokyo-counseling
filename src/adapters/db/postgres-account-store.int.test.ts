import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { connectDatabase } from "@/adapters/db/client";
import {
  createPostgresAccountStore,
  inactiveUsers,
  purgeSessions,
} from "@/adapters/db/postgres-account-store";
import { TEST_DATABASE_URL } from "@/adapters/db/test-database";
import { uuidv7 } from "@/adapters/crypto/ids";
import { CONSENT_DOCUMENT_VERSION, CONSENT_KINDS } from "@/core/contracts/account";

// Accounts and sessions against a real Postgres (03 §5, 04 §6 and §9).

const { db, pool } = connectDatabase(TEST_DATABASE_URL);
const store = createPostgresAccountStore(db);
const CONSENTS = CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSION }));
const DEV = { provider: "dev" as const, subject: "demo" };
const count = async (table: string) =>
  Number((await pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);

beforeEach(async () => {
  await pool.query("TRUNCATE users, consent_proofs CASCADE");
});

afterAll(async () => {
  await pool.end();
});

async function account(identity = DEV) {
  const userId = uuidv7();
  await store.createAccount({ userId, identity, nickname: "みどり", consents: CONSENTS });
  return userId;
}

describe("the account store", () => {
  it("creates the user, identity and consents together, and finds the user by identity", async () => {
    const userId = await account();
    expect(await store.userFor(DEV)).toBe(userId);
    expect(await store.account(userId)).toMatchObject({ nickname: "みどり", providers: ["dev"] });
    expect(await count("consents")).toBe(4);
  });

  it("creates nothing at all if any part fails (A5)", async () => {
    const userId = uuidv7();
    await expect(
      store.createAccount({
        userId,
        identity: DEV,
        nickname: null,
        consents: [
          { kind: "terms", documentVersion: "v" },
          { kind: "nonsense" as never, documentVersion: "v" },
        ],
      }),
    ).rejects.toThrow();
    expect(await count("users")).toBe(0);
    expect(await count("auth_identities")).toBe(0);
  });

  it("deletes everything in one go, keeping only consent proofs with no link to the person", async () => {
    const userId = await account();
    await store.createSession(Buffer.from("s1"), userId);
    await store.deleteEverything(userId, () => Buffer.alloc(32, 7));
    expect(await count("users")).toBe(0);
    expect(await count("sessions")).toBe(0);
    expect(await count("consents")).toBe(0);
    const proofs = await pool.query("SELECT kind, subject_hash FROM consent_proofs ORDER BY kind");
    expect(proofs.rows.map((row) => row.kind)).toEqual([...CONSENT_KINDS].sort());
    expect(proofs.rows.every((row) => Buffer.alloc(32, 7).equals(row.subject_hash))).toBe(true);
  });

  it("keeps sessions by hash, records use, and ends them", async () => {
    const userId = await account();
    const idHash = Buffer.alloc(32, 3);
    await store.createSession(idHash, userId);
    const before = await store.session(idHash);
    expect(before?.userId).toBe(userId);
    await pool.query("UPDATE sessions SET last_seen_at = now() - interval '1 hour'");
    await store.touchSession(idHash, userId);
    expect((await store.session(idHash))?.lastSeenAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    await store.deleteSession(idHash);
    expect(await store.session(idHash)).toBeNull();
  });

  it("purges sessions past 30 days or 7 days idle, and finds users idle for a year", async () => {
    const userId = await account();
    await store.createSession(Buffer.from("fresh"), userId);
    await store.createSession(Buffer.from("idle"), userId);
    await store.createSession(Buffer.from("old"), userId);
    await pool.query("UPDATE sessions SET last_seen_at = now() - interval '8 days' WHERE id_hash = $1", [
      Buffer.from("idle"),
    ]);
    await pool.query("UPDATE sessions SET created_at = now() - interval '31 days' WHERE id_hash = $1", [
      Buffer.from("old"),
    ]);
    expect(await purgeSessions(db, 30, 7)).toBe(2);
    expect(await count("sessions")).toBe(1);
    expect(await inactiveUsers(db, 365, 10)).toEqual([]);
    await pool.query("UPDATE users SET last_active_at = now() - interval '366 days'");
    expect(await inactiveUsers(db, 365, 10)).toEqual([userId]);
  });
});
