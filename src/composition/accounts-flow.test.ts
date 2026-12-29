import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseSigningKeys } from "@/adapters/crypto/hmac-token-signer";
import { hashSessionToken, newSessionToken, uuidv7 } from "@/adapters/crypto/ids";
import { createSealer } from "@/adapters/crypto/sealed";
import { createSubjectHasher } from "@/adapters/crypto/subject-hash";
import {
  createAccount,
  currentUser,
  deleteEverything,
  deleteInactiveAccounts,
  getAccount,
  renameAccount,
  signIn,
  signOut,
  type AccountDeps,
} from "@/application/accounts";
import { CONSENT_DOCUMENT_VERSIONS, CONSENT_KINDS, PROVIDERS } from "@/core/contracts/account";
import {
  INACTIVE_ACCOUNT_MS,
  PENDING_SIGN_UP_MS,
  RECENT_SIGN_IN_MS,
  SESSION_IDLE_MS,
  SESSION_MAX_AGE_MS,
  TOUCH_EVERY_MS,
} from "@/core/accounts/sessions";
import type { ConsentKind } from "@/core/contracts/account";
import type { AccountStore, Identity, SessionRecord } from "@/ports/account-store";

// Sign-in, consent and the account, wired with the real crypto (sealing, hashing, IDs) over a store that
// keeps the database's rules in memory. The Postgres store itself is integration-tested.

/** Accounts in memory, keeping the rules the database keeps (one transaction, cascading delete). */
function memoryStore(clock: { now: Date }) {
  const users = new Map<
    string,
    {
      nickname: string | null;
      lastActiveAt: Date;
      identities: Identity[];
      consents: { kind: ConsentKind; documentVersion: string; locale: "ja" | "en"; acceptedAt: string }[];
    }
  >();
  const sessions = new Map<string, SessionRecord>();
  const proofs: { subject: string; key: string; kind: string }[] = [];
  const key = (hash: Buffer) => hash.toString("hex");
  const userFor = (identity: Identity) => {
    for (const [id, user] of users)
      if (user.identities.some((i) => i.provider === identity.provider && i.subject === identity.subject))
        return id;
    return null;
  };
  const used = (userId: string) => {
    const user = users.get(userId);
    if (user) user.lastActiveAt = clock.now;
  };
  const store: AccountStore = {
    userFor: async (identity) => userFor(identity),
    async createAccount({ userId, identity, nickname, locale, consents }) {
      if (userFor(identity)) return "exists";
      users.set(userId, {
        nickname,
        lastActiveAt: clock.now,
        identities: [identity],
        consents: consents.map((c) => ({ ...c, locale, acceptedAt: clock.now.toISOString() })),
      });
      return "created";
    },
    async account(userId) {
      const user = users.get(userId);
      return user
        ? {
            nickname: user.nickname,
            providers: user.identities.map((i) => i.provider),
            consents: user.consents,
            keptUntil: new Date(user.lastActiveAt.getTime() + INACTIVE_ACCOUNT_MS).toISOString(),
          }
        : null;
    },
    async rename(userId, nickname) {
      const user = users.get(userId);
      if (user) user.nickname = nickname;
    },
    async deleteEverything(userId, proofSubject, { onlyIfIdleDays } = {}) {
      const user = users.get(userId);
      if (!user) return false;
      if (
        onlyIfIdleDays !== undefined &&
        clock.now.getTime() - user.lastActiveAt.getTime() < onlyIfIdleDays * 86_400_000
      )
        return false;
      for (const identity of user.identities)
        for (const consent of user.consents) {
          const subject = proofSubject(identity);
          proofs.push({ subject: subject.hash.toString("hex"), key: subject.key, kind: consent.kind });
        }
      users.delete(userId);
      await store.deleteSessionsFor(userId);
      return true;
    },
    async createSession(idHash, userId) {
      sessions.set(key(idHash), {
        userId,
        createdAt: clock.now,
        lastSeenAt: clock.now,
        authenticatedAt: clock.now,
      });
      used(userId);
    },
    async session(idHash) {
      return sessions.get(key(idHash)) ?? null;
    },
    async touchSession(idHash, userId) {
      const session = sessions.get(key(idHash));
      if (session) session.lastSeenAt = clock.now;
      used(userId);
    },
    async deleteSession(idHash) {
      sessions.delete(key(idHash));
    },
    async deleteSessionsFor(userId) {
      for (const [id, session] of sessions) if (session.userId === userId) sessions.delete(id);
    },
  };
  return { store, users, sessions, proofs };
}

const NOW = new Date("2026-12-21T09:00:00Z");
const DEV: Identity = { provider: "dev", subject: "demo" };
const CONSENTS = CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSIONS[kind] }));
const SIGN_UP = { adultConfirmed: true as const, locale: "ja" as const, consents: CONSENTS };
const identitySchema = z.object({ provider: z.enum(PROVIDERS), subject: z.string() });

function setup() {
  const clock = { now: NOW };
  const memory = memoryStore(clock);
  const forgotten: string[] = [];
  const deps: AccountDeps = {
    store: memory.store,
    pendingSignUp: createSealer(
      parseSigningKeys(`k1:${Buffer.alloc(32, 1).toString("base64")}`),
      "pending-sign-up",
      identitySchema,
    ),
    proofSubject: createSubjectHasher(Buffer.alloc(32, 2)),
    newSessionToken,
    hashSessionToken,
    newUserId: () => uuidv7(),
    now: () => clock.now,
    forgetDataKey: (userId) => forgotten.push(userId),
  };
  const pass = (ms: number) => {
    clock.now = new Date(clock.now.getTime() + ms);
  };
  return { deps, memory, pass, forgotten };
}

async function pending(s: ReturnType<typeof setup>, identity = DEV) {
  const started = await signIn(s.deps, identity);
  if (started.kind !== "pending") throw new Error("expected a pending sign-up");
  return started.pendingSignUp;
}

async function signedUp(s: ReturnType<typeof setup>, identity = DEV) {
  const created = await createAccount(s.deps, await pending(s, identity), { ...SIGN_UP, nickname: "みどり" });
  if (created.kind !== "created") throw new Error("expected an account");
  return created.sessionToken;
}

const userIds = (s: ReturnType<typeof setup>) => [...s.memory.users.keys()];

describe("signing in (04 §6)", () => {
  it("gives a new identity only a pending sign-up: no account exists before consent", async () => {
    const s = setup();
    expect(await signIn(s.deps, DEV)).toMatchObject({ kind: "pending" });
    expect(s.memory.users.size).toBe(0);
  });

  it("creates the account with its consents, their language and the nickname, and signs in", async () => {
    const s = setup();
    const token = await signedUp(s);
    expect(await getAccount(s.deps, token)).toMatchObject({
      nickname: "みどり",
      providers: ["dev"],
      consents: CONSENT_KINDS.map((kind) =>
        expect.objectContaining({ kind, documentVersion: CONSENT_DOCUMENT_VERSIONS[kind], locale: "ja" }),
      ),
      keptUntil: new Date(NOW.getTime() + INACTIVE_ACCOUNT_MS).toISOString(),
    });
  });

  it("refuses a pending sign-up that expired or was tampered with", async () => {
    const s = setup();
    const sealed = await pending(s);
    s.pass(PENDING_SIGN_UP_MS);
    expect(await createAccount(s.deps, sealed, SIGN_UP)).toEqual({ kind: "no_pending_sign_up" });
    expect(await createAccount(s.deps, "k1.forged.mac", SIGN_UP)).toEqual({ kind: "no_pending_sign_up" });
    expect(s.memory.users.size).toBe(0);
  });

  it("signs a known identity straight in, ending the session this browser already had", async () => {
    const s = setup();
    const first = await signedUp(s);
    const again = await signIn(s.deps, DEV, first);
    if (again.kind !== "signed_in") throw new Error("expected a session");
    expect(again.sessionToken).not.toBe(first);
    expect(await currentUser(s.deps, first)).toBeNull();
    expect(s.memory.sessions.size).toBe(1);
  });

  it("counts signing in as use, for the year-long inactivity clock (D3)", async () => {
    const s = setup();
    await signedUp(s);
    s.pass(300 * 86_400_000);
    await signIn(s.deps, DEV);
    expect(s.memory.users.get(userIds(s)[0] ?? "")?.lastActiveAt).toEqual(s.deps.now());
  });

  it("creates one account from a double tap; the second is refused, never a sign-in by the pending cookie", async () => {
    const s = setup();
    const sealed = await pending(s);
    const results = await Promise.all([
      createAccount(s.deps, sealed, SIGN_UP),
      createAccount(s.deps, sealed, SIGN_UP),
    ]);
    expect(results.map((r) => r.kind).sort()).toEqual(["created", "no_pending_sign_up"]);
    expect(s.memory.users.size).toBe(1);
    expect(s.memory.sessions.size).toBe(1);
  });

  it("ends the browser's earlier session when the account is created", async () => {
    const s = setup();
    const other = await signedUp(s, { provider: "dev", subject: "someone-else" });
    const created = await createAccount(s.deps, await pending(s), SIGN_UP, other);
    expect(created.kind).toBe("created");
    expect(await currentUser(s.deps, other)).toBeNull();
  });
});

describe("sessions (03 §1)", () => {
  it("end after 7 days idle, and the expired session is deleted", async () => {
    const s = setup();
    const token = await signedUp(s);
    s.pass(SESSION_IDLE_MS);
    expect(await currentUser(s.deps, token)).toBeNull();
    expect(s.memory.sessions.size).toBe(0);
  });

  it("end after 30 days however active", async () => {
    const s = setup();
    const token = await signedUp(s);
    for (let day = 0; day < 30; day += 1) {
      s.pass(SESSION_MAX_AGE_MS / 30);
      await currentUser(s.deps, token);
    }
    expect(await currentUser(s.deps, token)).toBeNull();
  });

  it("record use at most every few minutes", async () => {
    const s = setup();
    const token = await signedUp(s);
    const session = [...s.memory.sessions.values()][0];
    s.pass(TOUCH_EVERY_MS - 1);
    await currentUser(s.deps, token);
    expect(session?.lastSeenAt).toEqual(NOW);
    s.pass(1);
    await currentUser(s.deps, token);
    expect(session?.lastSeenAt.getTime()).toBe(NOW.getTime() + TOUCH_EVERY_MS);
  });

  it("end at sign-out, here only", async () => {
    const s = setup();
    const here = await signedUp(s);
    const elsewhere = await signIn(s.deps, DEV);
    if (elsewhere.kind !== "signed_in") throw new Error("expected a session");
    await signOut(s.deps, here);
    expect(await currentUser(s.deps, here)).toBeNull();
    expect(await currentUser(s.deps, elsewhere.sessionToken)).not.toBeNull();
  });

  it("all end when signing out everywhere", async () => {
    const s = setup();
    const here = await signedUp(s);
    const again = await signIn(s.deps, DEV);
    if (again.kind !== "signed_in") throw new Error("expected a session");
    await signOut(s.deps, here, { everywhere: true });
    expect(await currentUser(s.deps, here)).toBeNull();
    expect(await currentUser(s.deps, again.sessionToken)).toBeNull();
  });

  it("know nothing of a missing or unknown token, and signing those out does nothing", async () => {
    const s = setup();
    await signedUp(s);
    expect(await currentUser(s.deps, undefined)).toBeNull();
    expect(await currentUser(s.deps, newSessionToken())).toBeNull();
    await signOut(s.deps, undefined, { everywhere: true });
    await signOut(s.deps, newSessionToken(), { everywhere: true });
    expect(s.memory.sessions.size).toBe(1);
  });
});

describe("the account", () => {
  it("can be renamed, and only when signed in", async () => {
    const s = setup();
    const token = await signedUp(s);
    expect(await renameAccount(s.deps, token, null)).toBe(true);
    expect(await getAccount(s.deps, token)).toMatchObject({ nickname: null });
    expect(await renameAccount(s.deps, undefined, "x")).toBe(false);
    expect(await getAccount(s.deps, undefined)).toBeNull();
  });

  it("deletes everything, keeping only unlinked proof of each consent (FR11.6, 02 E1)", async () => {
    const s = setup();
    const token = await signedUp(s);
    const userId = await currentUser(s.deps, token);
    expect(await deleteEverything(s.deps, token)).toBe("deleted");
    expect(s.forgotten).toEqual([userId]);
    expect(s.memory.users.size).toBe(0);
    expect(s.memory.sessions.size).toBe(0);
    expect(s.memory.proofs.map((proof) => proof.kind).sort()).toEqual([...CONSENT_KINDS].sort());
    expect(s.memory.proofs[0]).toMatchObject({
      subject: expect.stringMatching(/^[0-9a-f]{64}$/),
      key: expect.stringMatching(/^[0-9a-f]{12}$/),
    });
    expect(await currentUser(s.deps, token)).toBeNull();
  });

  it("can't be deleted without a session", async () => {
    const s = setup();
    await signedUp(s);
    expect(await deleteEverything(s.deps, undefined)).toBe("signed_out");
    expect(s.memory.users.size).toBe(1);
    expect(s.forgotten).toEqual([]);
  });

  it("can't be deleted from a session signed in over a day ago: sign in again first", async () => {
    const s = setup();
    const token = await signedUp(s);
    s.pass(RECENT_SIGN_IN_MS);
    await currentUser(s.deps, token);
    expect(await deleteEverything(s.deps, token)).toBe("recent_sign_in_required");
    expect(s.memory.users.size).toBe(1);
    expect(s.forgotten).toEqual([]);
  });
});

describe("the yearly auto-deletion (D3)", () => {
  const idle = (s: ReturnType<typeof setup>) => async (limit: number, skip: readonly string[]) =>
    userIds(s)
      .filter((id) => !skip.includes(id))
      .filter((id) => {
        const user = s.memory.users.get(id);
        return user && s.deps.now().getTime() - user.lastActiveAt.getTime() >= INACTIVE_ACCOUNT_MS;
      })
      .slice(0, limit);

  it("deletes every account a year unused, in batches, as delete everything does", async () => {
    const s = setup();
    for (const subject of ["a", "b", "c"]) await signedUp(s, { provider: "dev", subject });
    s.pass(INACTIVE_ACCOUNT_MS);
    const deleted = await deleteInactiveAccounts({
      store: s.deps.store,
      proofSubject: s.deps.proofSubject,
      inactive: idle(s),
      onFailure: () => {},
      batch: 2,
    });
    expect(deleted).toBe(3);
    expect(s.memory.users.size).toBe(0);
    expect(s.memory.proofs).toHaveLength(3 * CONSENT_KINDS.length);
  });

  it("keeps someone who came back after the list was made (re-checked when deleting)", async () => {
    const s = setup();
    await signedUp(s);
    s.pass(INACTIVE_ACCOUNT_MS);
    const listed = await idle(s)(500, []);
    await signIn(s.deps, DEV);
    const deleted = await deleteInactiveAccounts({
      store: s.deps.store,
      proofSubject: s.deps.proofSubject,
      inactive: async (limit, skip) => listed.filter((id) => !skip.includes(id)).slice(0, limit),
      onFailure: () => {},
    });
    expect(deleted).toBe(0);
    expect(s.memory.users.size).toBe(1);
  });

  it("skips and reports an account that fails, never blocking the rest", async () => {
    const s = setup();
    for (const subject of ["a", "b", "c"]) await signedUp(s, { provider: "dev", subject });
    s.pass(INACTIVE_ACCOUNT_MS);
    const broken = userIds(s)[0];
    const failures: unknown[] = [];
    const deleted = await deleteInactiveAccounts({
      store: {
        ...s.deps.store,
        deleteEverything: (userId, proofSubject, options) =>
          userId === broken
            ? Promise.reject(new Error("lock timeout"))
            : s.deps.store.deleteEverything(userId, proofSubject, options),
      },
      proofSubject: s.deps.proofSubject,
      inactive: idle(s),
      onFailure: (error) => failures.push(error),
      batch: 1,
    });
    expect(deleted).toBe(2);
    expect(failures).toHaveLength(1);
    expect(userIds(s)).toEqual([broken]);
  });
});
