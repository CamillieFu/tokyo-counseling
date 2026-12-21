import type { AccountView, CreateAccountRequest } from "@/core/contracts/account";
import { CONSENT_DOCUMENT_VERSION } from "@/core/contracts/account";
import { PENDING_SIGN_UP_MS, sessionIsLive, sessionNeedsTouch } from "@/core/accounts/sessions";
import type { AccountStore, Identity } from "@/ports/account-store";

// Sign-in, consent and the account (03 §5, 04 §6 and §9). No account exists until the person has
// consented (A5): a new identity only gets a sealed, short-lived pending sign-up.

export interface AccountDeps {
  store: AccountStore;
  pendingSignUp: {
    seal(identity: Identity, expiresAt: Date): string;
    open(sealed: string | undefined, now: Date): Identity | null;
  };
  proofSubject(identity: Identity): Buffer;
  newSessionToken(): string;
  hashSessionToken(token: string): Buffer;
  newUserId(): string;
  now(): Date;
}

export type SignInResult =
  { kind: "signed_in"; sessionToken: string } | { kind: "pending"; pendingSignUp: string };

async function startSession(deps: AccountDeps, userId: string): Promise<string> {
  const token = deps.newSessionToken();
  await deps.store.createSession(deps.hashSessionToken(token), userId);
  return token;
}

/** After the provider vouched for the identity: a session if it has an account, the consent screen if not. */
export async function signIn(deps: AccountDeps, identity: Identity): Promise<SignInResult> {
  const userId = await deps.store.userFor(identity);
  if (userId) return { kind: "signed_in", sessionToken: await startSession(deps, userId) };
  const expiresAt = new Date(deps.now().getTime() + PENDING_SIGN_UP_MS);
  return { kind: "pending", pendingSignUp: deps.pendingSignUp.seal(identity, expiresAt) };
}

export type CreateAccountResult = { kind: "created"; sessionToken: string } | { kind: "no_pending_sign_up" };

/** The consent screen's answer: the account, its identity and its consents in one transaction. */
export async function createAccount(
  deps: AccountDeps,
  pendingSignUp: string | undefined,
  request: CreateAccountRequest,
): Promise<CreateAccountResult> {
  const identity = deps.pendingSignUp.open(pendingSignUp, deps.now());
  if (!identity) return { kind: "no_pending_sign_up" };
  // A second tab, or a double tap: the account already exists, so this is just a sign-in.
  const existing = await deps.store.userFor(identity);
  if (existing) return { kind: "created", sessionToken: await startSession(deps, existing) };
  const userId = deps.newUserId();
  await deps.store.createAccount({
    userId,
    identity,
    nickname: request.nickname ?? null,
    consents: request.consents.map(({ kind }) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSION })),
  });
  return { kind: "created", sessionToken: await startSession(deps, userId) };
}

/** The signed-in user, or null: an expired session is deleted, a live one's use is recorded. */
export async function currentUser(
  deps: AccountDeps,
  sessionToken: string | undefined,
): Promise<string | null> {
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
  return session.userId;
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

/** Delete everything (FR11.6): proofs of consent kept with no link to the person, all else gone. */
export async function deleteEverything(
  deps: AccountDeps,
  sessionToken: string | undefined,
): Promise<boolean> {
  const userId = await currentUser(deps, sessionToken);
  if (!userId) return false;
  await deps.store.deleteEverything(userId, deps.proofSubject);
  return true;
}

export async function signOut(deps: AccountDeps, sessionToken: string | undefined): Promise<void> {
  if (sessionToken) await deps.store.deleteSession(deps.hashSessionToken(sessionToken));
}
