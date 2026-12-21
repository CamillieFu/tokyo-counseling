import type { AccountView, ConsentKind, Provider } from "@/core/contracts/account";

export interface Identity {
  provider: Provider;
  subject: string;
}

export interface SessionRecord {
  userId: string;
  createdAt: Date;
  lastSeenAt: Date;
  authenticatedAt: Date;
}

/** Accounts and sessions (03 §5): Postgres in production and locally. */
export interface AccountStore {
  userFor(identity: Identity): Promise<string | null>;
  /** One transaction: the user, the identity and the consents, or nothing (A5). */
  createAccount(input: {
    userId: string;
    identity: Identity;
    nickname: string | null;
    consents: readonly { kind: ConsentKind; documentVersion: string }[];
  }): Promise<void>;
  account(userId: string): Promise<AccountView | null>;
  rename(userId: string, nickname: string | null): Promise<void>;
  /**
   * One transaction: every consent becomes a ConsentProof keyed by `proofSubject` (no link to the user),
   * then the user and everything under it is deleted (FR11.6). If anything fails, nothing is deleted.
   */
  deleteEverything(userId: string, proofSubject: (identity: Identity) => Buffer): Promise<void>;
  createSession(idHash: Buffer, userId: string): Promise<void>;
  session(idHash: Buffer): Promise<SessionRecord | null>;
  /** Records use: the session's last-seen time and the user's last activity (for D3). */
  touchSession(idHash: Buffer, userId: string): Promise<void>;
  deleteSession(idHash: Buffer): Promise<void>;
}
