import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseSigningKeys } from "@/adapters/crypto/hmac-token-signer";
import { hashSessionToken, newSessionToken, uuidv7 } from "@/adapters/crypto/ids";
import { createSealer } from "@/adapters/crypto/sealed";
import { createSubjectHasher } from "@/adapters/crypto/subject-hash";

const key = (byte: number) => Buffer.alloc(32, byte).toString("base64");
const KEYS = parseSigningKeys(`k1:${key(1)}`);
const NOW = new Date("2026-12-21T00:00:00Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);

describe("uuid v7", () => {
  it("is a version-7, RFC variant UUID", () => {
    expect(uuidv7()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("sorts by time", () => {
    expect(uuidv7(1_000) < uuidv7(2_000)).toBe(true);
  });
});

describe("session tokens", () => {
  it("are 256 random bits, and only their hash is kept", () => {
    const token = newSessionToken();
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(newSessionToken()).not.toBe(token);
    expect(hashSessionToken(token).equals(hashSessionToken(token))).toBe(true);
    expect(hashSessionToken(token)).toHaveLength(32);
  });
});

describe("a sealed value", () => {
  const schema = z.object({ provider: z.string(), subject: z.string() });
  const sealer = createSealer(KEYS, "pending", schema);
  const value = { provider: "dev", subject: "demo" };

  it("opens before it expires, and not after", () => {
    const sealed = sealer.seal(value, later(10_000));
    expect(sealer.open(sealed, NOW)).toEqual(value);
    expect(sealer.open(sealed, later(10_000))).toBeNull();
  });

  it("can't be altered, or opened by another purpose", () => {
    const sealed = sealer.seal(value, later(10_000));
    const [kid, payload, mac] = sealed.split(".");
    const forged = Buffer.from(
      JSON.stringify({ value: { provider: "dev", subject: "other" }, exp: Date.now() * 2 }),
    );
    expect(sealer.open(`${kid}.${forged.toString("base64url")}.${mac}`, NOW)).toBeNull();
    expect(createSealer(KEYS, "other", schema).open(sealed, NOW)).toBeNull();
    expect(sealer.open(`${kid}.${payload}`, NOW)).toBeNull();
    expect(sealer.open(undefined, NOW)).toBeNull();
  });
});

describe("the consent proof's subject", () => {
  it("is keyed and stable, differs by provider, and names its key", () => {
    const hash = createSubjectHasher(Buffer.alloc(32, 9));
    const line = hash({ provider: "line", subject: "u1" });
    expect(line.hash.equals(hash({ provider: "line", subject: "u1" }).hash)).toBe(true);
    expect(line.hash.equals(hash({ provider: "google", subject: "u1" }).hash)).toBe(false);
    expect(line.key).toMatch(/^[0-9a-f]{12}$/);
    expect(createSubjectHasher(Buffer.alloc(32, 8))({ provider: "line", subject: "u1" }).key).not.toBe(
      line.key,
    );
    expect(() => createSubjectHasher(Buffer.alloc(8))).toThrow(/32 bytes/);
  });
});
