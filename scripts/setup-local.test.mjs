import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { missingLines, parseEnv } from "./setup-local.mjs";

const fixedRandom = (n) => Buffer.alloc(n, 7);

describe("setup-local", () => {
  it("fills every variable for an empty file", () => {
    const names = missingLines("", fixedRandom).map((line) => line.split("=")[0]);
    assert.deepEqual(names.sort(), [
      "DATABASE_URL",
      "HIDAMARI_DEV_LOGIN",
      "HIDAMARI_ENV",
      "LOCAL_DATA_KEY",
      "RATE_LIMIT_HASH_KEY",
      "REDIS_URL",
      "SUBJECT_HASH_KEY",
      "TOKEN_SIGNING_KEYS",
    ]);
  });

  it("never overwrites an existing value", () => {
    const lines = missingLines("LOCAL_DATA_KEY=keep-me\nTOKEN_SIGNING_KEYS=k1:abc\n", fixedRandom);
    assert.ok(!lines.some((line) => line.startsWith("LOCAL_DATA_KEY=")));
    assert.ok(!lines.some((line) => line.startsWith("TOKEN_SIGNING_KEYS=")));
  });

  it("treats a blank value (as in .env.example) as missing", () => {
    const lines = missingLines("LOCAL_DATA_KEY=\n", fixedRandom);
    assert.ok(lines.some((line) => line.startsWith("LOCAL_DATA_KEY=")));
  });

  it("generates 32-byte keys and a key ID for token signing", () => {
    const lines = missingLines("", fixedRandom);
    const key = lines
      .find((line) => line.startsWith("LOCAL_DATA_KEY="))
      ?.split("=")
      .slice(1)
      .join("=");
    assert.equal(Buffer.from(key, "base64").length, 32);
    assert.match(
      lines.find((line) => line.startsWith("TOKEN_SIGNING_KEYS=")),
      /^TOKEN_SIGNING_KEYS=k1:/,
    );
  });

  it("is a no-op when everything is present", () => {
    const complete = missingLines("", fixedRandom).join("\n");
    assert.deepEqual(missingLines(complete, fixedRandom), []);
  });

  it("parses KEY=value lines and ignores comments", () => {
    assert.deepEqual([...parseEnv("# note\nA=1\nB=\n")], [["A", "1"]]);
  });
});
