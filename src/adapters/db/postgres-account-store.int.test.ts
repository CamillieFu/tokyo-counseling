import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { connectDatabase } from "@/adapters/db/client";
import {
  createPostgresAccountStore,
  inactiveUsers,
  purgeSessions,
} from "@/adapters/db/postgres-account-store";
import { TEST_DATABASE_URL } from "@/adapters/db/test-database";
import { uuidv7 } from "@/adapters/crypto/ids";
import { INACTIVE_ACCOUNT_MS } from "@/core/accounts/sessions";
import { CONSENT_DOCUMENT_VERSIONS, CONSENT_KINDS } from "@/core/contracts/account";

// Accounts and sessions against a real Postgres (03 §5, 04 §6 and §9).

const { db, pool } = connectDatabase(TEST_DATABASE_URL);
const store = createPostgresAccountStore(db);
const CONSENTS = CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSIONS[kind] }));
const SUBJECT = { hash: Buffer.alloc(32, 7), key: "test-key-fp" };
const USER_TABLES = [
  "users",
  "user_keys",
  "auth_identities",
  "consents",
  "memory_notes",
  "next_steps",
  "push_subscriptions",
  "sessions",
];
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
  expect(
    await store.createAccount({ userId, identity, nickname: "みどり", locale: "ja", consents: CONSENTS }),
  ).toBe("created");
  return userId;
}

describe("the account store", () => {
  it("creates the user, identity and consents together, and finds the user by identity", async () => {
    const userId = await account();
    expect(await store.userFor(DEV)).toBe(userId);
    const shown = await store.account(userId);
    expect(shown).toMatchObject({ nickname: "みどり", providers: ["dev"] });
    expect(shown?.consents.every((consent) => consent.locale === "ja")).toBe(true);
    expect(Date.parse(shown?.keptUntil ?? "") - Date.now()).toBeGreaterThan(INACTIVE_ACCOUNT_MS - 60_000);
    expect(await count("consents")).toBe(4);
  });

  it('answers "exists" for a second account on the same identity (a double tap), not an error', async () => {
    await account();
    const twice = await Promise.all([
      store.createAccount({
        userId: uuidv7(),
        identity: { provider: "dev", subject: "tap" },
        nickname: null,
        locale: "en",
        consents: CONSENTS,
      }),
      store.createAccount({
        userId: uuidv7(),
        identity: { provider: "dev", subject: "tap" },
        nickname: null,
        locale: "en",
        consents: CONSENTS,
      }),
    ]);
    expect(twice.sort()).toEqual(["created", "exists"]);
    expect(
      await store.createAccount({
        userId: uuidv7(),
        identity: DEV,
        nickname: null,
        locale: "ja",
        consents: CONSENTS,
      }),
    ).toBe("exists");
    expect(await count("users")).toBe(2);
  });

  it("creates nothing at all if any part fails (A5)", async () => {
    const userId = uuidv7();
    await expect(
      store.createAccount({
        userId,
        identity: DEV,
        nickname: null,
        locale: "ja",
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
    const ct = Buffer.from("ciphertext");
    await pool.query("INSERT INTO user_keys (user_id, wrapped_dek, key_ref) VALUES ($1, $2, 'local:v1')", [
      userId,
      ct,
    ]);
    await pool.query(
      "INSERT INTO memory_notes (id, user_id, text_ct, kind, sensitivity, source) VALUES ($1, $2, $3, 'feeling', 'normal', 'written_by_user')",
      [uuidv7(), userId, ct],
    );
    await pool.query(
      "INSERT INTO next_steps (id, user_id, plan_ct, check_in_channel, status) VALUES ($1, $2, $3, 'next_visit', 'planned')",
      [uuidv7(), userId, ct],
    );
    await pool.query(
      "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES ($1, $2, 'https://push.example/1', 'p', 'a')",
      [uuidv7(), userId],
    );
    expect(await store.deleteEverything(userId, () => SUBJECT)).toBe(true);
    for (const table of USER_TABLES) expect(await count(table), table).toBe(0);
    const proofs = await pool.query(
      "SELECT kind, subject_hash, subject_key, locale, adult_confirmed_at FROM consent_proofs ORDER BY kind",
    );
    expect(proofs.rows.map((row) => row.kind)).toEqual([...CONSENT_KINDS].sort());
    for (const row of proofs.rows) {
      expect(SUBJECT.hash.equals(row.subject_hash)).toBe(true);
      expect(row).toMatchObject({ subject_key: SUBJECT.key, locale: "ja" });
      expect(row.adult_confirmed_at).toBeInstanceOf(Date);
    }
  });

  it("deletes an idle account only if it's still idle when deleting (D3)", async () => {
    const userId = await account();
    expect(await store.deleteEverything(userId, () => SUBJECT, { onlyIfIdleDays: 365 })).toBe(false);
    await pool.query("UPDATE users SET last_active_at = now() - interval '366 days'");
    expect(await store.deleteEverything(userId, () => SUBJECT, { onlyIfIdleDays: 365 })).toBe(true);
    expect(await store.deleteEverything(userId, () => SUBJECT)).toBe(false);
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

  it("counts a new session as use, and ends every session of a user at once", async () => {
    const userId = await account();
    const other = await account({ provider: "dev", subject: "other" });
    await pool.query("UPDATE users SET last_active_at = now() - interval '300 days'");
    await store.createSession(Buffer.from("a"), userId);
    await store.createSession(Buffer.from("b"), userId);
    await store.createSession(Buffer.from("c"), other);
    expect(await inactiveUsers(db, 200, 10)).toEqual([]);
    await store.deleteSessionsFor(userId);
    expect(await count("sessions")).toBe(1);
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
    expect(await inactiveUsers(db, 365, 10, [userId])).toEqual([]);
  });
});
