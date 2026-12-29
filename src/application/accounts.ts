import type { AccountView, CreateAccountRequest } from "@/core/contracts/account";
import { CONSENT_DOCUMENT_VERSIONS } from "@/core/contracts/account";
import {
  INACTIVE_ACCOUNT_MS,
  PENDING_SIGN_UP_MS,
  sessionIsLive,
  sessionNeedsTouch,
  signedInRecently,
} from "@/core/accounts/sessions";
import type { AccountStore, Identity, ProofSubject, SessionRecord } from "@/ports/account-store";

// Sign-in, consent and the account (03 §5, 04 §6 and §9). No account exists until the person has
// consented (A5): a new identity only gets a sealed, short-lived pending sign-up.

export interface AccountDeps {
  store: AccountStore;
  pendingSignUp: {
    seal(identity: Identity, expiresAt: Date): string;
    open(sealed: string | undefined, now: Date): Identity | null;
  };
  proofSubject(identity: Identity): ProofSubject;
  newSessionToken(): string;
  hashSessionToken(token: string): Buffer;
  newUserId(): string;
  now(): Date;
  /** Drops the user's data key from this process's memory (06 §2). */
  forgetDataKey(userId: string): void;
}

export type SignInResult =
  { kind: "signed_in"; sessionToken: string } | { kind: "pending"; pendingSignUp: string };

/** A new session, ending whichever one this browser had: a shared phone never keeps two (05 §7). */
async function startSession(
  deps: AccountDeps,
  userId: string,
  replacing: string | undefined,
): Promise<string> {
  if (replacing) await deps.store.deleteSession(deps.hashSessionToken(replacing));
  const token = deps.newSessionToken();
  await deps.store.createSession(deps.hashSessionToken(token), userId);
  return token;
}

/** After the provider vouched for the identity: a session if it has an account, the consent screen if not. */
export async function signIn(
  deps: AccountDeps,
  identity: Identity,
  currentSession?: string,
): Promise<SignInResult> {
  const userId = await deps.store.userFor(identity);
  if (userId) return { kind: "signed_in", sessionToken: await startSession(deps, userId, currentSession) };
  const expiresAt = new Date(deps.now().getTime() + PENDING_SIGN_UP_MS);
  return { kind: "pending", pendingSignUp: deps.pendingSignUp.seal(identity, expiresAt) };
}

export type CreateAccountResult = { kind: "created"; sessionToken: string } | { kind: "no_pending_sign_up" };

/**
 * The consent screen's answer: the account, its identity and its consents in one transaction. A pending
 * sign-up only ever creates an account: once one exists for the identity it's refused (so a copied
 * cookie can't be replayed as a sign-in), and the person simply signs in again.
 */
export async function createAccount(
  deps: AccountDeps,
  pendingSignUp: string | undefined,
  request: CreateAccountRequest,
  currentSession?: string,
): Promise<CreateAccountResult> {
  const identity = deps.pendingSignUp.open(pendingSignUp, deps.now());
  if (!identity) return { kind: "no_pending_sign_up" };
  const userId = deps.newUserId();
  const created = await deps.store.createAccount({
    userId,
    identity,
    nickname: request.nickname ?? null,
    locale: request.locale,
    consents: request.consents.map(({ kind }) => ({
      kind,
      documentVersion: CONSENT_DOCUMENT_VERSIONS[kind],
    })),
  });
  if (created === "exists") return { kind: "no_pending_sign_up" };
  return { kind: "created", sessionToken: await startSession(deps, userId, currentSession) };
}

/** The live session, or null: an expired one is deleted, a live one's use is recorded. */
async function liveSession(
  deps: AccountDeps,
  sessionToken: string | undefined,
): Promise<SessionRecord | null> {
  if (!sessionToken) return null;
  const idHash = deps.hashSessionToken(sessionToken);
  const session = await deps.store.session(idHash);
  if (!session) return null;
  const now = deps.now();
  if (!sessionIsLive(session, now)) {
    await deps.store.deleteSession(idHash);
    return null;
  }
  if (sessionNeedsTouch(session, now)) await deps.store.touchSession(idHash, session.userId);
  return session;
}

export async function currentUser(
  deps: AccountDeps,
  sessionToken: string | undefined,
): Promise<string | null> {
  return (await liveSession(deps, sessionToken))?.userId ?? null;
}

export async function getAccount(
  deps: AccountDeps,
  sessionToken: string | undefined,
): Promise<AccountView | null> {
  const userId = await currentUser(deps, sessionToken);
  return userId ? deps.store.account(userId) : null;
}

export async function renameAccount(
  deps: AccountDeps,
  sessionToken: string | undefined,
  nickname: string | null,
): Promise<boolean> {
  const userId = await currentUser(deps, sessionToken);
  if (!userId) return false;
  await deps.store.rename(userId, nickname);
  return true;
}

export type DeleteResult = "deleted" | "signed_out" | "recent_sign_in_required";

/**
 * Delete everything (FR11.6): proofs of consent kept with no link to the person, all else gone. Only
 * after a recent sign-in, so whoever picks up a phone with an old session can't wipe the account.
 */
export async function deleteEverything(
  deps: AccountDeps,
  sessionToken: string | undefined,
): Promise<DeleteResult> {
  const session = await liveSession(deps, sessionToken);
  if (!session) return "signed_out";
  if (!signedInRecently(session, deps.now())) return "recent_sign_in_required";
  await deps.store.deleteEverything(session.userId, deps.proofSubject);
  deps.forgetDataKey(session.userId);
  return "deleted";
}

/** Signs out here, or everywhere: every session of the account (a phone someone else has). */
export async function signOut(
  deps: AccountDeps,
  sessionToken: string | undefined,
  { everywhere = false }: { everywhere?: boolean } = {},
): Promise<void> {
  if (!sessionToken) return;
  if (everywhere) {
    const session = await liveSession(deps, sessionToken);
    if (session) await deps.store.deleteSessionsFor(session.userId);
  }
  await deps.store.deleteSession(deps.hashSessionToken(sessionToken));
}

/**
 * The yearly auto-deletion (D3), as "delete everything" does it: each account in its own transaction,
 * re-checked there (someone who came back is kept). One that fails is skipped and reported, never
 * blocking the rest. Returns how many were deleted.
 */
export async function deleteInactiveAccounts(input: {
  store: AccountStore;
  proofSubject: (identity: Identity) => ProofSubject;
  inactive: (limit: number, skip: readonly string[]) => Promise<string[]>;
  onFailure: (error: unknown) => void;
  batch?: number;
}): Promise<number> {
  const { store, proofSubject, inactive, onFailure, batch = 500 } = input;
  const idleDays = INACTIVE_ACCOUNT_MS / 86_400_000;
  const failed: string[] = [];
  let deleted = 0;
  for (;;) {
    const users = await inactive(batch, failed);
    for (const userId of users) {
      try {
        if (await store.deleteEverything(userId, proofSubject, { onlyIfIdleDays: idleDays })) deleted += 1;
      } catch (error) {
        failed.push(userId);
        onFailure(error);
      }
    }
    if (users.length < batch) return deleted;
  }
}
