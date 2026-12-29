import { randomBytes } from "node:crypto";
import { gcmOpen, gcmSeal } from "@/adapters/crypto/gcm";
import type { KeyProvider } from "@/ports/key-provider";

export const LOCAL_KEY_REF = "local:v1";

/**
 * Wraps data keys with `LOCAL_DATA_KEY` (AES-256-GCM, the user ID as associated data, like KMS's
 * encryption context), for local runs only: the environment guard refuses it in production (ADR 0008).
 */
export function createLocalKeyProvider(localKey: Buffer): KeyProvider {
  if (localKey.length !== 32) throw new Error("LOCAL_DATA_KEY must be 32 bytes, base64-encoded");
  const boundTo = (userId: string) => Buffer.from(`hidamari:dek:v1:${userId}`);
  return {
    async generate(userId) {
      const plaintext = randomBytes(32);
      return { plaintext, wrapped: gcmSeal(localKey, boundTo(userId), plaintext), keyRef: LOCAL_KEY_REF };
    },
    async unwrap(userId, { wrapped, keyRef }) {
      if (keyRef !== LOCAL_KEY_REF) throw new Error("this data key wasn't wrapped by the local key provider");
      return gcmOpen(localKey, boundTo(userId), wrapped);
    },
  };
}
