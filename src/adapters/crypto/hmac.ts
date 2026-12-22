import { createHmac, timingSafeEqual } from "node:crypto";

export const mac = (key: Buffer, input: string): Buffer => createHmac("sha256", key).update(input).digest();

/** Compares a MAC in constant time. */
export function sameMac(expected: Buffer, givenBase64Url: string): boolean {
  const given = Buffer.from(givenBase64Url, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
