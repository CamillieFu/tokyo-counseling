import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createFieldCipher } from "@/adapters/crypto/field-cipher";
import { createLocalKeyProvider } from "@/adapters/crypto/local-key-provider";
import { uuidv7 } from "@/adapters/crypto/ids";
import { connectDatabase } from "@/adapters/db/client";
import { createPostgresUserKeyStore } from "@/adapters/db/postgres-user-key-store";
import { TEST_DATABASE_URL } from "@/adapters/db/test-database";

// The wrapped data keys in `user_keys` against a real Postgres (06 §2).

const { db, pool } = connectDatabase(TEST_DATABASE_URL);
const keys = createPostgresUserKeyStore(db);
const provider = createLocalKeyProvider(Buffer.alloc(32, 7));
const NOTE = { table: "memory_notes", column: "text_ct", rowId: uuidv7() };

async function newUser(): Promise<string> {
  const id = uuidv7();
  await pool.query("INSERT INTO users (id, adult_confirmed_at) VALUES ($1, now())", [id]);
  return id;
}

beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
});

afterAll(async () => {
  await pool.end();
});

describe("the data keys in Postgres", () => {
  it("keeps the first key stored for a user, so tasks racing to make one agree", async () => {
    const user = await newUser();
    expect(await keys.find(user)).toBeNull();
    const [a, b] = await Promise.all([provider.generate(user), provider.generate(user)]);
    const kept = await Promise.all([keys.keep(user, a), keys.keep(user, b)]);
    expect(kept[0]).toEqual(kept[1]);
    expect(await keys.find(user)).toEqual(kept[0]);
    expect(kept[0]?.keyRef).toBe("local:v1");
  });

  it("encrypts and decrypts through stored keys, across a restart", async () => {
    const user = await newUser();
    const sealed = await createFieldCipher({ keys, provider }).encrypt(user, NOTE, "最近ねむれない");
    expect(await createFieldCipher({ keys, provider }).decrypt(user, NOTE, sealed)).toBe("最近ねむれない");
  });

  it("goes with the user: deleting the user deletes the key", async () => {
    const user = await newUser();
    await keys.keep(user, await provider.generate(user));
    await pool.query("DELETE FROM users WHERE id = $1", [user]);
    expect(await keys.find(user)).toBeNull();
  });

  it("can't make a key for a user who doesn't exist", async () => {
    const ghost = uuidv7();
    await expect(keys.keep(ghost, await provider.generate(ghost))).rejects.toThrow();
  });
});
