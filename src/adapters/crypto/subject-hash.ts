import { createHash } from "node:crypto";
import { mac } from "@/adapters/crypto/hmac";

/** A ConsentProof's subject, and which key made it (so the key can be rotated). */
export interface ProofSubject {
  hash: Buffer;
  key: string;
}

/**
 * The ConsentProof's subject (02 E1): HMAC-SHA256(SUBJECT_HASH_KEY, provider:subject). Proves a person
 * consented, after deletion, without keeping who they were; only the holder of the key could test an ID.
 */
export function createSubjectHasher(key: Buffer) {
  if (key.length < 32) throw new Error("SUBJECT_HASH_KEY must be at least 32 bytes");
  // A fingerprint of the key, never the key: tells proofs made with different keys apart.
  const fingerprint = createHash("sha256").update(key).digest("hex").slice(0, 12);
  return (identity: { provider: string; subject: string }): ProofSubject => ({
    hash: mac(key, `${identity.provider}:${identity.subject}`),
    key: fingerprint,
  });
}
