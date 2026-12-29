/** Where an encrypted value lives: its associated data, so it can't be moved to another place (06 §2). */
export interface FieldLocation {
  table: string;
  column: string;
  rowId: string;
}

/** Encrypts one field with its user's data key: AES-256-GCM, the location as associated data (06 §2). */
export interface FieldCipher {
  encrypt(userId: string, at: FieldLocation, plaintext: string): Promise<Buffer>;
  /** Throws when the value was changed, moved, or made with another user's key. */
  decrypt(userId: string, at: FieldLocation, ciphertext: Buffer): Promise<string>;
  /** Drops the user's cached data key: on "delete everything". */
  forget(userId: string): void;
}
