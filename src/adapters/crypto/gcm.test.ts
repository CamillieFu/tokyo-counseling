import { describe, expect, it } from "vitest";
import { gcmOpen, gcmSeal } from "@/adapters/crypto/gcm";

const KEY = Buffer.alloc(32, 1);
const AAD = Buffer.from("hidamari:test");

describe("AES-256-GCM", () => {
  it("seals nothing into an IV and a tag, and opens it again", () => {
    const sealed = gcmSeal(KEY, AAD, Buffer.alloc(0));
    expect(sealed).toHaveLength(28);
    expect(gcmOpen(KEY, AAD, sealed)).toHaveLength(0);
  });

  it("refuses a value shorter than an IV and a tag", () => {
    expect(() => gcmOpen(KEY, AAD, Buffer.alloc(27))).toThrow("too short");
  });

  it("refuses another key or other associated data", () => {
    const sealed = gcmSeal(KEY, AAD, Buffer.from("secret"));
    expect(() => gcmOpen(Buffer.alloc(32, 2), AAD, sealed)).toThrow(/unable to authenticate data/);
    expect(() => gcmOpen(KEY, Buffer.from("elsewhere"), sealed)).toThrow(/unable to authenticate data/);
  });
});
