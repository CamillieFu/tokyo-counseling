import { mac } from "@/adapters/crypto/hmac";

/**
 * The ConsentProof's subject (02 E1): HMAC-SHA256(SUBJECT_HASH_KEY, provider:subject). Proves a person
 * consented, after deletion, without keeping who they were.
 */
export function createSubjectHasher(key: Buffer) {
  if (key.length < 32) throw new Error("SUBJECT_HASH_KEY must be at least 32 bytes");
  return (identity: { provider: string; subject: string }): Buffer =>
    mac(key, `${identity.provider}:${identity.subject}`);
}
