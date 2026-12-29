import { gcmOpen, gcmSeal, GCM_OVERHEAD } from "@/adapters/crypto/gcm";
import type { FieldCipher, FieldLocation } from "@/ports/field-cipher";
import type { KeyProvider } from "@/ports/key-provider";
import type { UserKeyStore } from "@/ports/user-key-store";

/** A signed-in conversation unwraps its key at most once in this long (06 §2). */
export const DATA_KEY_TTL_MS = 5 * 60_000;
/** Enough for every active user of one task; beyond it the oldest key is dropped and unwrapped again. */
export const MAX_CACHED_KEYS = 10_000;
/** How often keys past their 5 minutes are dropped, even when nobody is asking for keys. */
export const SWEEP_MS = 60_000;
const VERSION = 0x01;

export const associatedData = ({ table, column, rowId }: FieldLocation): Buffer =>
  Buffer.from(`hidamari:v1:${table}:${column}:${rowId}`);

/**
 * Envelope encryption (06 §2): `0x01 ‖ IV ‖ ciphertext ‖ tag` under the user's data key. The key is made
 * on the user's first encryption (never by a read), unwrapped through the `KeyProvider`, and kept in
 * memory for 5 minutes; requests that arrive while it's being unwrapped share the one call.
 */
export function createFieldCipher({
  keys,
  provider,
  now = Date.now,
  schedule = (sweep) => setInterval(sweep, SWEEP_MS).unref(),
}: {
  keys: UserKeyStore;
  provider: KeyProvider;
  now?: () => number;
  schedule?: (sweep: () => void) => void;
}): FieldCipher {
  // In insertion order, which is expiry order: every entry lives exactly DATA_KEY_TTL_MS.
  const cache = new Map<string, { key: Promise<Buffer>; expiresAt: number }>();

  const sweepExpired = (at: number) => {
    for (const [userId, entry] of cache) {
      if (entry.expiresAt > at) return;
      cache.delete(userId);
    }
  };
  schedule(() => sweepExpired(now()));

  const load = async (userId: string, create: boolean): Promise<Buffer> => {
    const stored = await keys.find(userId);
    if (stored) return provider.unwrap(userId, stored);
    if (!create) throw new Error("no data key for this user");
    const fresh = await provider.generate(userId);
    const kept = await keys.keep(userId, fresh);
    // Another task made this user's key first: use theirs, so every value has one key.
    return kept.wrapped.equals(fresh.wrapped) ? fresh.plaintext : provider.unwrap(userId, kept);
  };

  const dataKey = (userId: string, { create }: { create: boolean }): Promise<Buffer> => {
    const at = now();
    sweepExpired(at);
    const hit = cache.get(userId);
    if (hit) return hit.key;
    if (cache.size >= MAX_CACHED_KEYS) cache.delete(cache.keys().next().value as string);
    const entry = { key: load(userId, create), expiresAt: at + DATA_KEY_TTL_MS };
    cache.set(userId, entry);
    // A failed unwrap isn't kept: the next request tries again.
    entry.key.catch(() => {
      if (cache.get(userId) === entry) cache.delete(userId);
    });
    return entry.key;
  };

  return {
    async encrypt(userId, at, plaintext) {
      const sealed = gcmSeal(
        await dataKey(userId, { create: true }),
        associatedData(at),
        Buffer.from(plaintext, "utf8"),
      );
      return Buffer.concat([Buffer.of(VERSION), sealed]);
    },
    async decrypt(userId, at, ciphertext) {
      if (ciphertext.length < 1 + GCM_OVERHEAD || ciphertext[0] !== VERSION)
        throw new Error("not a version-1 encrypted field");
      return gcmOpen(
        await dataKey(userId, { create: false }),
        associatedData(at),
        ciphertext.subarray(1),
      ).toString("utf8");
    },
    forget(userId) {
      cache.delete(userId);
    },
  };
}
