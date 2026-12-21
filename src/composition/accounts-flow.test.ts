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
  getAccount,
  renameAccount,
  signIn,
  signOut,
  type AccountDeps,
} from "@/application/accounts";
import { CONSENT_DOCUMENT_VERSION, CONSENT_KINDS, PROVIDERS } from "@/core/contracts/account";
import {
  PENDING_SIGN_UP_MS,
  SESSION_IDLE_MS,
  SESSION_MAX_AGE_MS,
  TOUCH_EVERY_MS,
} from "@/core/accounts/sessions";
import type { AccountStore, Identity, SessionRecord } from "@/ports/account-store";

// Sign-in, consent and the account, wired with the real crypto (sealing, hashing, IDs) over a store that
// keeps the database's rules in memory. The Postgres store itself is integration-tested.

/** Accounts in memory, keeping the rules the database keeps (one transaction, cascading delete). */
function memoryStore(clock: { now: Date }) {
  const users = new Map<
    string,
    {
      nickname: string | null;
      identities: Identity[];
      consents: { kind: string; documentVersion: string; acceptedAt: string }[];
    }
  >();
  const sessions = new Map<string, SessionRecord>();
  const proofs: { subject: string; kind: string }[] = [];
  const key = (hash: Buffer) => hash.toString("hex");
  const store: AccountStore = {
    async userFor(identity) {
      for (const [id, user] of users)
        if (user.identities.some((i) => i.provider === identity.provider && i.subject === identity.subject))
          return id;
      return null;
    },
    async createAccount({ userId, identity, nickname, consents }) {
      users.set(userId, {
        nickname,
        identities: [identity],
        consents: consents.map((c) => ({ ...c, acceptedAt: clock.now.toISOString() })),
      });
    },
    async account(userId) {
      const user = users.get(userId);
      return user
        ? {
            nickname: user.nickname,
            providers: user.identities.map((i) => i.provider),
            consents: user.consents as never,
          }
        : null;
    },
    async rename(userId, nickname) {
      const user = users.get(userId);
      if (user) user.nickname = nickname;
    },
    async deleteEverything(userId, proofSubject) {
      const user = users.get(userId);
      if (!user) return;
      for (const identity of user.identities)
        for (const consent of user.consents)
          proofs.push({ subject: proofSubject(identity).toString("hex"), kind: consent.kind });
      users.delete(userId);
      for (const [id, session] of sessions) if (session.userId === userId) sessions.delete(id);
    },
    async createSession(idHash, userId) {
      sessions.set(key(idHash), {
        userId,
        createdAt: clock.now,
        lastSeenAt: clock.now,
        authenticatedAt: clock.now,
      });
    },
    async session(idHash) {
      return sessions.get(key(idHash)) ?? null;
    },
    async touchSession(idHash) {
      const session = sessions.get(key(idHash));
      if (session) session.lastSeenAt = clock.now;
    },
    async deleteSession(idHash) {
      sessions.delete(key(idHash));
    },
  };
  return { store, users, sessions, proofs };
}

const NOW = new Date("2026-12-21T09:00:00Z");
const DEV: Identity = { provider: "dev", subject: "demo" };
const CONSENTS = CONSENT_KINDS.map((kind) => ({ kind, documentVersion: CONSENT_DOCUMENT_VERSION }) as const);
const identitySchema = z.object({ provider: z.enum(PROVIDERS), subject: z.string() });

function setup() {
  const clock = { now: NOW };
  const memory = memoryStore(clock);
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
  };
  const pass = (ms: number) => {
    clock.now = new Date(clock.now.getTime() + ms);
  };
  return { deps, memory, pass };
}

async function signedUp(s: ReturnType<typeof setup>) {
  const started = await signIn(s.deps, DEV);
  if (started.kind !== "pending") throw new Error("expected a pending sign-up");
  const created = await createAccount(s.deps, started.pendingSignUp, {
    adultConfirmed: true,
    consents: [...CONSENTS],
    nickname: "みどり",
  });
  if (created.kind !== "created") throw new Error("expected an account");
  return created.sessionToken;
}

describe("signing in (04 §6)", () => {
  it("gives a new identity only a pending sign-up: no account exists before consent", async () => {
    const s = setup();
    expect(await signIn(s.deps, DEV)).toMatchObject({ kind: "pending" });
    expect(s.memory.users.size).toBe(0);
  });

  it("creates the account with its consents and nickname, and signs in", async () => {
    const s = setup();
    const token = await signedUp(s);
    expect(await getAccount(s.deps, token)).toMatchObject({
      nickname: "みどり",
      providers: ["dev"],
      consents: CONSENT_KINDS.map((kind) =>
        expect.objectContaining({ kind, documentVersion: CONSENT_DOCUMENT_VERSION }),
      ),
    });
  });

  it("refuses a pending sign-up that expired or was tampered with", async () => {
    const s = setup();
    const started = await signIn(s.deps, DEV);
    if (started.kind !== "pending") throw new Error();
    s.pass(PENDING_SIGN_UP_MS);
    const body = { adultConfirmed: true as const, consents: [...CONSENTS] };
    expect(await createAccount(s.deps, started.pendingSignUp, body)).toEqual({ kind: "no_pending_sign_up" });
    expect(await createAccount(s.deps, "k1.forged.mac", body)).toEqual({ kind: "no_pending_sign_up" });
    expect(s.memory.users.size).toBe(0);
  });

  it("signs a known identity straight in, with a new session each time", async () => {
    const s = setup();
    const first = await signedUp(s);
    const again = await signIn(s.deps, DEV);
    expect(again).toMatchObject({ kind: "signed_in" });
    expect(again.kind === "signed_in" && again.sessionToken).not.toBe(first);
  });

  it("treats a second consent for the same identity (a double tap) as a sign-in, not a second account", async () => {
    const s = setup();
    const started = await signIn(s.deps, DEV);
    if (started.kind !== "pending") throw new Error();
    const body = { adultConfirmed: true as const, consents: [...CONSENTS] };
    await createAccount(s.deps, started.pendingSignUp, body);
    expect(await createAccount(s.deps, started.pendingSignUp, body)).toMatchObject({ kind: "created" });
    expect(s.memory.users.size).toBe(1);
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

  it("end at sign-out", async () => {
    const s = setup();
    const token = await signedUp(s);
    await signOut(s.deps, token);
    expect(await currentUser(s.deps, token)).toBeNull();
  });

  it("know nothing of a missing or unknown token", async () => {
    const s = setup();
    expect(await currentUser(s.deps, undefined)).toBeNull();
    expect(await currentUser(s.deps, newSessionToken())).toBeNull();
  });
});

describe("the account", () => {
  it("can be renamed, and only when signed in", async () => {
    const s = setup();
    const token = await signedUp(s);
    expect(await renameAccount(s.deps, token, null)).toBe(true);
    expect(await getAccount(s.deps, token)).toMatchObject({ nickname: null });
    expect(await renameAccount(s.deps, undefined, "x")).toBe(false);
  });

  it("deletes everything, keeping only unlinked proof of each consent (FR11.6, 02 E1)", async () => {
    const s = setup();
    const token = await signedUp(s);
    expect(await deleteEverything(s.deps, token)).toBe(true);
    expect(s.memory.users.size).toBe(0);
    expect(s.memory.sessions.size).toBe(0);
    expect(s.memory.proofs.map((proof) => proof.kind).sort()).toEqual([...CONSENT_KINDS].sort());
    expect(s.memory.proofs[0]?.subject).toMatch(/^[0-9a-f]{64}$/);
    expect(await currentUser(s.deps, token)).toBeNull();
  });

  it("can't be deleted without a session", async () => {
    const s = setup();
    await signedUp(s);
    expect(await deleteEverything(s.deps, undefined)).toBe(false);
    expect(s.memory.users.size).toBe(1);
  });
});
