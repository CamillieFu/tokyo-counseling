import { and, eq, notInArray, sql } from "drizzle-orm";
import type { Database } from "@/adapters/db/client";
import { authIdentities, consentProofs, consents, sessions, users } from "@/adapters/db/schema";
import { INACTIVE_ACCOUNT_MS } from "@/core/accounts/sessions";
import type { AccountStore, Identity } from "@/ports/account-store";

const isUniqueViolation = (error: unknown): boolean => {
  for (let current: unknown = error; current; current = (current as { cause?: unknown }).cause)
    if ((current as { code?: unknown }).code === "23505") return true;
  return false;
};

export function createPostgresAccountStore(db: Database): AccountStore {
  return {
    async userFor(identity) {
      const [row] = await db
        .select({ userId: authIdentities.userId })
        .from(authIdentities)
        .where(
          and(
            eq(authIdentities.provider, identity.provider),
            eq(authIdentities.providerSubject, identity.subject),
          ),
        );
      return row?.userId ?? null;
    },

    async createAccount({ userId, identity, nickname, locale, consents: given }) {
      try {
        await db.transaction(async (tx) => {
          await tx.insert(users).values({ id: userId, nickname, adultConfirmedAt: sql`now()` });
          await tx
            .insert(authIdentities)
            .values({ userId, provider: identity.provider, providerSubject: identity.subject });
          await tx.insert(consents).values(given.map((consent) => ({ userId, locale, ...consent })));
        });
        return "created";
      } catch (error) {
        // The identity's primary key: another request created this account first.
        if (isUniqueViolation(error)) return "exists";
        throw error;
      }
    },

    async account(userId) {
      const [user] = await db
        .select({ nickname: users.nickname, lastActiveAt: users.lastActiveAt })
        .from(users)
        .where(eq(users.id, userId));
      if (!user) return null;
      const providers = await db
        .select({ provider: authIdentities.provider })
        .from(authIdentities)
        .where(eq(authIdentities.userId, userId));
      const given = await db
        .select({
          kind: consents.kind,
          documentVersion: consents.documentVersion,
          locale: consents.locale,
          acceptedAt: consents.acceptedAt,
        })
        .from(consents)
        .where(eq(consents.userId, userId));
      return {
        nickname: user.nickname,
        providers: providers.map((row) => row.provider),
        consents: given.map((row) => ({ ...row, acceptedAt: row.acceptedAt.toISOString() })),
        keptUntil: new Date(user.lastActiveAt.getTime() + INACTIVE_ACCOUNT_MS).toISOString(),
      };
    },

    async rename(userId, nickname) {
      await db.update(users).set({ nickname }).where(eq(users.id, userId));
    },

    async deleteEverything(userId, proofSubject, { onlyIfIdleDays } = {}) {
      return db.transaction(async (tx) => {
        // Locked for the transaction: someone coming back mid-deletion either wins or is deleted, never half.
        const [user] = await tx
          .select({ adultConfirmedAt: users.adultConfirmedAt })
          .from(users)
          .where(
            onlyIfIdleDays === undefined
              ? eq(users.id, userId)
              : and(
                  eq(users.id, userId),
                  sql`${users.lastActiveAt} < now() - make_interval(days => ${onlyIfIdleDays})`,
                ),
          )
          .for("update");
        if (!user) return false;
        const identities = await tx
          .select({ provider: authIdentities.provider, subject: authIdentities.providerSubject })
          .from(authIdentities)
          .where(eq(authIdentities.userId, userId));
        const given = await tx.select().from(consents).where(eq(consents.userId, userId));
        const proofs = identities.flatMap((identity: Identity) => {
          const subject = proofSubject(identity);
          return given.map((consent) => ({
            subjectHash: subject.hash,
            subjectKey: subject.key,
            kind: consent.kind,
            documentVersion: consent.documentVersion,
            locale: consent.locale,
            acceptedAt: consent.acceptedAt,
            adultConfirmedAt: user.adultConfirmedAt,
          }));
        });
        if (proofs.length > 0) await tx.insert(consentProofs).values(proofs);
        // Every child of users goes with it (ON DELETE CASCADE): identities, consents, sessions, notes,
        // steps, keys, push subscriptions.
        await tx.delete(users).where(eq(users.id, userId));
        return true;
      });
    },

    async createSession(idHash, userId) {
      await db.transaction(async (tx) => {
        await tx.insert(sessions).values({ idHash, userId });
        await tx
          .update(users)
          .set({ lastActiveAt: sql`now()` })
          .where(eq(users.id, userId));
      });
    },

    async session(idHash) {
      const [row] = await db
        .select({
          userId: sessions.userId,
          createdAt: sessions.createdAt,
          lastSeenAt: sessions.lastSeenAt,
          authenticatedAt: sessions.authenticatedAt,
        })
        .from(sessions)
        .where(eq(sessions.idHash, idHash));
      return row ?? null;
    },

    async touchSession(idHash, userId) {
      await db
        .update(sessions)
        .set({ lastSeenAt: sql`now()` })
        .where(eq(sessions.idHash, idHash));
      await db
        .update(users)
        .set({ lastActiveAt: sql`now()` })
        .where(eq(users.id, userId));
    },

    async deleteSession(idHash) {
      await db.delete(sessions).where(eq(sessions.idHash, idHash));
    },

    async deleteSessionsFor(userId) {
      await db.delete(sessions).where(eq(sessions.userId, userId));
    },
  };
}

/** Users idle longer than `idleDays`, oldest first, for the auto-deletion job (D3). */
export async function inactiveUsers(
  db: Database,
  idleDays: number,
  limit: number,
  skip: readonly string[] = [],
): Promise<string[]> {
  const idle = sql`${users.lastActiveAt} < now() - make_interval(days => ${idleDays})`;
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(skip.length > 0 ? and(idle, notInArray(users.id, [...skip])) : idle)
    .orderBy(users.lastActiveAt)
    .limit(limit);
  return rows.map((row) => row.id);
}

/** Sessions past their 30-day maximum or 7 days idle (purge-sessions). */
export async function purgeSessions(db: Database, maxAgeDays: number, idleDays: number): Promise<number> {
  const deleted = await db
    .delete(sessions)
    .where(
      sql`${sessions.createdAt} < now() - make_interval(days => ${maxAgeDays})
          OR ${sessions.lastSeenAt} < now() - make_interval(days => ${idleDays})`,
    )
    .returning({ idHash: sessions.idHash });
  return deleted.length;
}
