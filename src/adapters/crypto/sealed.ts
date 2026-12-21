import type { z } from "zod";
import { mac, sameMac } from "@/adapters/crypto/hmac";
import type { SigningKeys } from "@/adapters/crypto/hmac-token-signer";

/**
 * A small signed value with an expiry, for a cookie (e.g. a pending sign-up): `kid.payload.mac`. Each
 * purpose has its own domain, so a value sealed for one can never be opened as another.
 */
export function createSealer<T>({ keys, current }: SigningKeys, domain: string, schema: z.ZodType<T>) {
  const currentKey = keys.get(current);
  if (!currentKey) throw new Error(`current signing key ${current} is missing`);
  // "seal:" first, so no domain can ever produce a conversation token's or a reply signature's input.
  const input = (payload: string) => `seal:${domain}:v1:${payload}`;
  return {
    seal(value: T, expiresAt: Date): string {
      const payload = Buffer.from(JSON.stringify({ value, exp: expiresAt.getTime() })).toString("base64url");
      return `${current}.${payload}.${mac(currentKey, input(payload)).toString("base64url")}`;
    },
    open(sealed: string | undefined, now: Date): T | null {
      if (!sealed || sealed.length > 2_000) return null;
      const [kid, payload, signature, ...rest] = sealed.split(".");
      const key = kid === undefined ? undefined : keys.get(kid);
      if (!key || payload === undefined || signature === undefined || rest.length > 0) return null;
      if (!sameMac(mac(key, input(payload)), signature)) return null;
      try {
        const { value, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
          value: unknown;
          exp: unknown;
        };
        if (typeof exp !== "number" || exp <= now.getTime()) return null;
        const parsed = schema.safeParse(value);
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },
  };
}
