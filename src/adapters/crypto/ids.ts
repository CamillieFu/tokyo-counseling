import { createHash, randomBytes } from "node:crypto";

/** A UUID v7 (RFC 9562): the time first, so new rows land at the end of their index. */
export function uuidv7(now = Date.now()): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(now, 0, 6);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A session's cookie value: 256 random bits. Only its hash is ever stored. */
export const newSessionToken = (): string => randomBytes(32).toString("base64url");

export const hashSessionToken = (token: string): Buffer => createHash("sha256").update(token).digest();
