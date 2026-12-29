/** A user's data key as stored in `user_keys`: wrapped, and which key wrapped it (06 §2). */
export interface WrappedKey {
  wrapped: Buffer;
  /** The KMS key ARN, or "local:v1". */
  keyRef: string;
}

/**
 * Makes and unwraps per-user data keys (ADR 0005). Each is bound to its user: a wrapped key only
 * unwraps for the user it was made for. KMS in production; a key from the environment locally.
 */
export interface KeyProvider {
  /** A new 256-bit data key: the plaintext stays in memory, the wrapped form is stored. */
  generate(userId: string): Promise<WrappedKey & { plaintext: Buffer }>;
  unwrap(userId: string, key: WrappedKey): Promise<Buffer>;
}
