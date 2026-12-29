import { DecryptCommand, GenerateDataKeyCommand, KMSClient } from "@aws-sdk/client-kms";
import type { KeyProvider } from "@/ports/key-provider";

/**
 * Data keys from AWS KMS (ADR 0005), each bound to its user by the encryption context `{ user_id }`:
 * KMS refuses to unwrap one for anyone else, and CloudTrail logs every unwrap with the user it was for.
 */
export function createKmsKeyProvider(keyId: string, client = new KMSClient({})): KeyProvider {
  const context = (userId: string) => ({ user_id: userId });
  return {
    async generate(userId) {
      const { Plaintext, CiphertextBlob, KeyId } = await client.send(
        new GenerateDataKeyCommand({ KeyId: keyId, KeySpec: "AES_256", EncryptionContext: context(userId) }),
      );
      if (!Plaintext || !CiphertextBlob || !KeyId) throw new Error("KMS returned no data key");
      return { plaintext: Buffer.from(Plaintext), wrapped: Buffer.from(CiphertextBlob), keyRef: KeyId };
    },
    async unwrap(userId, { wrapped, keyRef }) {
      // The key that wrapped it, not today's KMS_KEY_ID. Yearly rotation keeps the ARN; moving to another
      // key also needs the old ARN kept in the task role's policy (06 §2).
      const { Plaintext } = await client.send(
        new DecryptCommand({ CiphertextBlob: wrapped, KeyId: keyRef, EncryptionContext: context(userId) }),
      );
      if (!Plaintext) throw new Error("KMS returned no plaintext");
      return Buffer.from(Plaintext);
    },
  };
}
