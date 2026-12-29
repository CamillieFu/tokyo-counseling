import { describe, expect, it } from "vitest";
import { createLocalKeyProvider, LOCAL_KEY_REF } from "@/adapters/crypto/local-key-provider";

const ALICE = "0192f2a0-0000-7000-8000-000000000001";
const provider = createLocalKeyProvider(Buffer.alloc(32, 7));

describe("the local key provider", () => {
  it("makes random 256-bit keys that unwrap only for their user", async () => {
    const made = await provider.generate(ALICE);
    expect(made.plaintext).toHaveLength(32);
    expect(made.keyRef).toBe(LOCAL_KEY_REF);
    expect(made.wrapped.includes(made.plaintext)).toBe(false);
    expect((await provider.unwrap(ALICE, made)).equals(made.plaintext)).toBe(true);
    await expect(provider.unwrap("someone-else", made)).rejects.toThrow(/unable to authenticate data/);
    expect((await provider.generate(ALICE)).plaintext.equals(made.plaintext)).toBe(false);
  });

  it("refuses a key wrapped by KMS, or by another local key", async () => {
    const made = await provider.generate(ALICE);
    await expect(
      provider.unwrap(ALICE, { ...made, keyRef: "arn:aws:kms:ap-northeast-1:1:key/x" }),
    ).rejects.toThrow("wasn't wrapped by the local key provider");
    await expect(createLocalKeyProvider(Buffer.alloc(32, 8)).unwrap(ALICE, made)).rejects.toThrow(
      /unable to authenticate data/,
    );
  });

  it.each([0, 16, 31, 33])("refuses a LOCAL_DATA_KEY of %i bytes", (length) => {
    expect(() => createLocalKeyProvider(Buffer.alloc(length))).toThrow("LOCAL_DATA_KEY must be 32 bytes");
  });
});
