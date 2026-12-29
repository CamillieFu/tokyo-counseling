import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV_BYTES = 12;
const TAG_BYTES = 16;
/** The smallest sealed value: an IV and a tag around nothing. */
export const GCM_OVERHEAD = IV_BYTES + TAG_BYTES;

/** AES-256-GCM with a random 96-bit IV: `IV ‖ ciphertext ‖ tag` (06 §2). */
export function gcmSeal(key: Buffer, aad: Buffer, plaintext: Buffer): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]);
}

/** Throws when the value is too short, was changed, or was sealed with another key or associated data. */
export function gcmOpen(key: Buffer, aad: Buffer, sealed: Buffer): Buffer {
  if (sealed.length < GCM_OVERHEAD) throw new Error("the sealed value is too short");
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, IV_BYTES), {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(aad);
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
  return Buffer.concat([
    decipher.update(sealed.subarray(IV_BYTES, sealed.length - TAG_BYTES)),
    decipher.final(),
  ]);
}
