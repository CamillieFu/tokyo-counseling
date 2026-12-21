import type { AccountView, ConsentKind, Provider } from "@/core/contracts/account";

/** A ConsentProof's subject: the keyed hash and which key made it. */
export interface ProofSubject {
  hash: Buffer;
  key: string;
}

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
  /**
   * One transaction: the user, the identity and the consents, or nothing (A5). "exists" when the
   * identity already has an account (e.g. two taps at once).
   */
  createAccount(input: {
    userId: string;
    identity: Identity;
    nickname: string | null;
    locale: "ja" | "en";
    consents: readonly { kind: ConsentKind; documentVersion: string }[];
  }): Promise<"created" | "exists">;
  account(userId: string): Promise<AccountView | null>;
  rename(userId: string, nickname: string | null): Promise<void>;
  /**
   * One transaction: every consent becomes a ConsentProof keyed by `proofSubject` (no link to the user),
   * then the user and everything under it is deleted (FR11.6). If anything fails, nothing is deleted.
   * With `onlyIfIdleDays`, only if the user is still idle that long, checked inside the transaction (D3).
   * Returns whether the user was deleted.
   */
  deleteEverything(
    userId: string,
    proofSubject: (identity: Identity) => ProofSubject,
    options?: { onlyIfIdleDays?: number },
  ): Promise<boolean>;
  /** A new session; signing in also counts as use, for the year-long inactivity clock (D3). */
  createSession(idHash: Buffer, userId: string): Promise<void>;
  session(idHash: Buffer): Promise<SessionRecord | null>;
  /** Records use: the session's last-seen time and the user's last activity (for D3). */
  touchSession(idHash: Buffer, userId: string): Promise<void>;
  deleteSession(idHash: Buffer): Promise<void>;
  /** Every session of this user: sign out everywhere. */
  deleteSessionsFor(userId: string): Promise<void>;
}
