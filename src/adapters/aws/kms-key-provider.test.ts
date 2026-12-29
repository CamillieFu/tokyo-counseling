import { describe, expect, it, vi } from "vitest";
import { createKmsKeyProvider } from "@/adapters/aws/kms-key-provider";

const ALICE = "0192f2a0-0000-7000-8000-000000000001";
const KEY_ARN = "arn:aws:kms:ap-northeast-1:111122223333:key/1234abcd-12ab-34cd-56ef-1234567890ab";

const fakeKms = (answer: Record<string, unknown>) => {
  const send = vi.fn(async (_command: { input: unknown }) => answer);
  return { send, provider: createKmsKeyProvider("alias/hidamari-data", { send } as never) };
};

describe("the KMS key provider", () => {
  it("asks KMS for a 256-bit data key bound to the user, and keeps the ARN that made it", async () => {
    const { send, provider } = fakeKms({
      Plaintext: new Uint8Array(32).fill(1),
      CiphertextBlob: new Uint8Array([9, 9, 9]),
      KeyId: KEY_ARN,
    });
    const made = await provider.generate(ALICE);
    expect(send.mock.calls[0]?.[0].input).toEqual({
      KeyId: "alias/hidamari-data",
      KeySpec: "AES_256",
      EncryptionContext: { user_id: ALICE },
    });
    expect(made).toEqual({
      plaintext: Buffer.alloc(32, 1),
      wrapped: Buffer.from([9, 9, 9]),
      keyRef: KEY_ARN,
    });
  });

  it("unwraps with the key that wrapped it and the same user, so KMS refuses anyone else's", async () => {
    const { send, provider } = fakeKms({ Plaintext: new Uint8Array(32).fill(2) });
    const plaintext = await provider.unwrap(ALICE, { wrapped: Buffer.from([9]), keyRef: KEY_ARN });
    expect(send.mock.calls[0]?.[0].input).toEqual({
      CiphertextBlob: Buffer.from([9]),
      KeyId: KEY_ARN,
      EncryptionContext: { user_id: ALICE },
    });
    expect(plaintext).toEqual(Buffer.alloc(32, 2));
  });

  it.each([
    ["the wrapped key", { Plaintext: new Uint8Array(32), KeyId: KEY_ARN }],
    ["the key's ARN", { Plaintext: new Uint8Array(32), CiphertextBlob: new Uint8Array([9]) }],
  ])("fails rather than keep a data key without %s", async (_missing, answer) => {
    await expect(fakeKms(answer).provider.generate(ALICE)).rejects.toThrow("KMS returned no data key");
  });

  it("fails rather than use an empty answer", async () => {
    const { provider } = fakeKms({});
    await expect(provider.generate(ALICE)).rejects.toThrow("KMS returned no data key");
    await expect(provider.unwrap(ALICE, { wrapped: Buffer.from([9]), keyRef: KEY_ARN })).rejects.toThrow(
      "KMS returned no plaintext",
    );
  });
});
