import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrateDatabase } from "@/adapters/db/client";

// The schema against a real Postgres (the compose container locally, a service container in CI): the
// rules the database itself enforces (06 §1), so a bug in the app can't break them.

const url = new URL(process.env.DATABASE_URL ?? "postgres://hidamari:local-only@127.0.0.1:5432/hidamari");
if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname)) {
  throw new Error(`Integration tests empty their database; refusing to run against ${url.hostname}`);
}
const MIGRATIONS = resolve(import.meta.dirname, "migrations");

let db: Client;

beforeAll(async () => {
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  // What the local init script does; CI's service container starts before checkout and can't mount it.
  await admin.query(`ALTER DATABASE ${admin.database ?? "hidamari"} SET hidamari.env = 'local'`);
  await admin.end();
  await migrateDatabase(url.toString(), MIGRATIONS);
  db = new Client({ connectionString: url.toString() });
  await db.connect();
});

afterAll(async () => {
  await db.end();
});

beforeEach(async () => {
  await db.query("TRUNCATE users, consent_proofs, spend_slots, feedback_daily, usage_counters CASCADE");
});

async function user(): Promise<string> {
  const id = randomUUID();
  await db.query("INSERT INTO users (id, adult_confirmed_at) VALUES ($1, now())", [id]);
  return id;
}

const note = (userId: string, kind: string, sensitivity: string) =>
  db.query(
    `INSERT INTO memory_notes (id, user_id, text_ct, kind, sensitivity, source)
     VALUES ($1, $2, '\\x00', $3, $4, 'written_by_user')`,
    [randomUUID(), userId, kind, sensitivity],
  );

const step = (userId: string, status = "planned") =>
  db.query(
    `INSERT INTO next_steps (id, user_id, plan_ct, check_in_channel, status, closed_at)
     VALUES ($1, $2, '\\x00', 'next_visit', $3, CASE WHEN $3 = 'planned' THEN NULL ELSE now() END)`,
    [randomUUID(), userId, status],
  );

describe("the migrations", () => {
  it("apply again without changing anything", async () => {
    await expect(migrateDatabase(url.toString(), MIGRATIONS)).resolves.toBeUndefined();
  });
});

describe("what the database enforces (06 §1)", () => {
  it("keeps an 'avoid' note careful, always (A13)", async () => {
    const id = await user();
    await expect(note(id, "avoid", "normal")).rejects.toThrow(/memory_notes_avoid_careful/);
    await expect(note(id, "avoid", "careful")).resolves.toBeDefined();
  });

  it("allows one open step per person, and any number of closed ones", async () => {
    const id = await user();
    await step(id);
    await expect(step(id)).rejects.toThrow(/next_steps_one_open_idx/);
    await expect(step(id, "done")).resolves.toBeDefined();
  });

  it("keeps a nickname to 30 characters", async () => {
    await expect(
      db.query("INSERT INTO users (id, nickname, adult_confirmed_at) VALUES ($1, $2, now())", [
        randomUUID(),
        "あ".repeat(31),
      ]),
    ).rejects.toThrow(/users_nickname_length/);
  });

  it("deletes everything under a user with one DELETE", async () => {
    const id = await user();
    await note(id, "feeling", "normal");
    await step(id);
    await db.query("INSERT INTO sessions (id_hash, user_id) VALUES ('\\x01', $1)", [id]);
    await db.query("DELETE FROM users WHERE id = $1", [id]);
    const left = await db.query(
      `SELECT (SELECT count(*) FROM memory_notes) + (SELECT count(*) FROM next_steps)
            + (SELECT count(*) FROM sessions) AS n`,
    );
    expect(Number(left.rows[0].n)).toBe(0);
  });
});

describe("the test sign-in's database guard (05 §7, ADR 0008)", () => {
  const devIdentity = (userId: string) =>
    db.query("INSERT INTO auth_identities (user_id, provider, provider_subject) VALUES ($1, 'dev', 'demo')", [
      userId,
    ]);

  it("accepts a dev identity in a database marked local", async () => {
    await expect(devIdentity(await user())).resolves.toBeDefined();
  });

  it("rejects it anywhere else, fail-closed", async () => {
    const id = await user();
    await db.query("SET hidamari.env = ''");
    try {
      await expect(devIdentity(id)).rejects.toThrow(/only allowed in a local database/);
    } finally {
      await db.query("RESET hidamari.env");
    }
  });
});
