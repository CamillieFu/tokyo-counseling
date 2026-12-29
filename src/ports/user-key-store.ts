import type { WrappedKey } from "@/ports/key-provider";

/** The wrapped data keys in `user_keys` (06 §2). */
export interface UserKeyStore {
  find(userId: string): Promise<WrappedKey | null>;
  /** Stores the key unless the user already has one, and returns whichever is stored. */
  keep(userId: string, key: WrappedKey): Promise<WrappedKey>;
}
