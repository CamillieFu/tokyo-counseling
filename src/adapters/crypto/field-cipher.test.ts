import { describe, expect, it, vi } from "vitest";
import {
  associatedData,
  createFieldCipher,
  DATA_KEY_TTL_MS,
  MAX_CACHED_KEYS,
} from "@/adapters/crypto/field-cipher";
import { createLocalKeyProvider } from "@/adapters/crypto/local-key-provider";
import type { WrappedKey } from "@/ports/key-provider";
import type { UserKeyStore } from "@/ports/user-key-store";

// Envelope encryption (06 §2) over the local key provider and a store that keeps `user_keys`' rule
// (one key per user, the first stored wins). The Postgres store itself is integration-tested.

const ALICE = "0192f2a0-0000-7000-8000-000000000001";
const BOB = "0192f2a0-0000-7000-8000-000000000002";
/** Node's AES-GCM failure: the tag didn't match the key, IV, associated data and bytes. */
const UNAUTHENTIC = /unable to authenticate data/;
const NOTE = { table: "memory_notes", column: "text_ct", rowId: "0192f2a0-0000-7000-8000-0000000000aa" };

function memoryKeys() {
  const rows = new Map<string, WrappedKey>();
  const keys: UserKeyStore = {
    find: async (userId) => rows.get(userId) ?? null,
    async keep(userId, key) {
      if (!rows.has(userId)) rows.set(userId, key);
      return rows.get(userId) as WrappedKey;
    },
  };
  return { rows, keys };
}

function setup() {
  const clock = { now: 0 };
  const { rows, keys } = memoryKeys();
  const provider = createLocalKeyProvider(Buffer.alloc(32, 7));
  const calls = { generate: vi.spyOn(provider, "generate"), unwrap: vi.spyOn(provider, "unwrap") };
  const timer = { sweep: () => {} };
  const cipher = createFieldCipher({
    keys,
    provider,
    now: () => clock.now,
    schedule: (sweep) => {
      timer.sweep = sweep;
    },
  });
  return { cipher, rows, keys, provider, calls, clock, timer };
}

describe("the field cipher", () => {
  it("round-trips text, including Japanese, with a fresh IV each time", async () => {
    const { cipher } = setup();
    const text = "最近ねむれない。 I can't sleep lately.";
    const a = await cipher.encrypt(ALICE, NOTE, text);
    const b = await cipher.encrypt(ALICE, NOTE, text);
    expect(a.equals(b)).toBe(false);
    expect(a[0]).toBe(0x01);
    expect(a).toHaveLength(1 + 12 + Buffer.byteLength(text) + 16);
    expect(a.includes(Buffer.from("ねむれない"))).toBe(false);
    expect(await cipher.decrypt(ALICE, NOTE, a)).toBe(text);
    expect(await cipher.decrypt(ALICE, NOTE, await cipher.encrypt(ALICE, NOTE, ""))).toBe("");
  });

  it.each([
    ["another row", { rowId: "0192f2a0-0000-7000-8000-0000000000bb" }],
    ["another column", { column: "plan_ct" }],
    ["another table", { table: "next_steps" }],
  ])("refuses a value copied into %s", async (_where, moved) => {
    const { cipher } = setup();
    const sealed = await cipher.encrypt(ALICE, NOTE, "secret");
    await expect(cipher.decrypt(ALICE, { ...NOTE, ...moved }, sealed)).rejects.toThrow(UNAUTHENTIC);
  });

  it("refuses another user's value, a changed byte, and anything that isn't version 1", async () => {
    const { cipher } = setup();
    const sealed = await cipher.encrypt(ALICE, NOTE, "secret");
    await cipher.encrypt(BOB, NOTE, "bob's own");
    await expect(cipher.decrypt(BOB, NOTE, sealed)).rejects.toThrow(UNAUTHENTIC);
    const flipped = Buffer.from(sealed);
    flipped[20] = (flipped[20] ?? 0) ^ 1;
    await expect(cipher.decrypt(ALICE, NOTE, flipped)).rejects.toThrow(UNAUTHENTIC);
    await expect(
      cipher.decrypt(ALICE, NOTE, Buffer.concat([Buffer.of(2), sealed.subarray(1)])),
    ).rejects.toThrow("not a version-1 encrypted field");
    await expect(cipher.decrypt(ALICE, NOTE, sealed.subarray(0, 28))).rejects.toThrow(
      "not a version-1 encrypted field",
    );
  });

  it("never makes a key to read: a user without one has nothing to decrypt", async () => {
    const { cipher, rows, calls } = setup();
    const sealed = await cipher.encrypt(ALICE, NOTE, "secret");
    await expect(cipher.decrypt(BOB, NOTE, sealed)).rejects.toThrow("no data key for this user");
    expect(rows.has(BOB)).toBe(false);
    expect(calls.generate).toHaveBeenCalledOnce();
    await cipher.encrypt(BOB, NOTE, "first");
    expect(rows.has(BOB)).toBe(true);
  });

  it("drops keys past their 5 minutes on a timer, keeping newer ones", async () => {
    const { cipher, calls, clock, timer } = setup();
    await cipher.encrypt(ALICE, NOTE, "a");
    clock.now += DATA_KEY_TTL_MS / 2;
    await cipher.encrypt(BOB, NOTE, "b");
    clock.now += DATA_KEY_TTL_MS / 2;
    timer.sweep();
    await cipher.encrypt(BOB, NOTE, "b");
    expect(calls.unwrap).not.toHaveBeenCalled();
    await cipher.encrypt(ALICE, NOTE, "a");
    expect(calls.unwrap).toHaveBeenCalledOnce();
  });

  it("names the field in its associated data", () => {
    expect(associatedData(NOTE).toString()).toBe(`hidamari:v1:memory_notes:text_ct:${NOTE.rowId}`);
  });

  it("makes a user's key on first use, stores it wrapped, and reuses it after a restart", async () => {
    const { cipher, rows, keys, provider, calls } = setup();
    const sealed = await cipher.encrypt(ALICE, NOTE, "secret");
    expect(calls.generate).toHaveBeenCalledOnce();
    expect(rows.get(ALICE)).toMatchObject({ keyRef: "local:v1" });
    const restarted = createFieldCipher({ keys, provider });
    expect(await restarted.decrypt(ALICE, NOTE, sealed)).toBe("secret");
    expect(calls.generate).toHaveBeenCalledOnce();
    expect(calls.unwrap).toHaveBeenCalledOnce();
  });

  it("unwraps once per 5 minutes, sharing one call between requests that arrive together", async () => {
    const { cipher, keys, provider, calls, clock } = setup();
    await cipher.encrypt(ALICE, NOTE, "first");
    const other = createFieldCipher({ keys, provider, now: () => clock.now });
    await Promise.all([other.encrypt(ALICE, NOTE, "a"), other.encrypt(ALICE, NOTE, "b")]);
    expect(calls.unwrap).toHaveBeenCalledOnce();
    clock.now += DATA_KEY_TTL_MS - 1;
    await other.encrypt(ALICE, NOTE, "c");
    expect(calls.unwrap).toHaveBeenCalledOnce();
    clock.now += 1;
    await other.encrypt(ALICE, NOTE, "d");
    expect(calls.unwrap).toHaveBeenCalledTimes(2);
  });

  it("uses the key another task stored first, so every value has one key", async () => {
    const { rows, keys, provider, calls } = setup();
    const theirs = await provider.generate(ALICE);
    const racing: UserKeyStore = {
      find: async () => null,
      async keep(userId, key) {
        rows.set(userId, theirs);
        return keys.keep(userId, key);
      },
    };
    const cipher = createFieldCipher({ keys: racing, provider });
    const sealed = await cipher.encrypt(ALICE, NOTE, "secret");
    expect(calls.unwrap).toHaveBeenCalledOnce();
    expect(await createFieldCipher({ keys, provider }).decrypt(ALICE, NOTE, sealed)).toBe("secret");
  });

  it("forgets a key on request, and doesn't keep a failed unwrap", async () => {
    const { cipher, calls } = setup();
    await cipher.encrypt(ALICE, NOTE, "secret");
    cipher.forget(ALICE);
    await cipher.encrypt(ALICE, NOTE, "again");
    expect(calls.unwrap).toHaveBeenCalledOnce();
    cipher.forget(ALICE);
    calls.unwrap.mockRejectedValueOnce(new Error("KMS is down"));
    await expect(cipher.encrypt(ALICE, NOTE, "x")).rejects.toThrow("KMS is down");
    await expect(cipher.encrypt(ALICE, NOTE, "y")).resolves.toBeInstanceOf(Buffer);
    expect(calls.unwrap).toHaveBeenCalledTimes(3);
  });

  it("drops the oldest key when the cache is full", async () => {
    const { cipher, calls } = setup();
    const users = Array.from({ length: MAX_CACHED_KEYS + 1 }, (_, i) => `user-${i}`);
    for (const user of users) await cipher.encrypt(user, NOTE, "x");
    expect(calls.unwrap).not.toHaveBeenCalled();
    await cipher.encrypt(users[1] as string, NOTE, "x");
    expect(calls.unwrap).not.toHaveBeenCalled();
    await cipher.encrypt(users[0] as string, NOTE, "x");
    expect(calls.unwrap).toHaveBeenCalledOnce();
  });
});
