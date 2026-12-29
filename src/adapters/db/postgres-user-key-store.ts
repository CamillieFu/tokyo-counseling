import { eq } from "drizzle-orm";
import type { Database } from "@/adapters/db/client";
import { userKeys } from "@/adapters/db/schema";
import type { UserKeyStore } from "@/ports/user-key-store";

export function createPostgresUserKeyStore(db: Database): UserKeyStore {
  const find = async (userId: string) => {
    const [row] = await db
      .select({ wrapped: userKeys.wrappedDek, keyRef: userKeys.keyRef })
      .from(userKeys)
      .where(eq(userKeys.userId, userId));
    return row ?? null;
  };
  return {
    find,
    async keep(userId, key) {
      // The primary key settles a race between tasks: the first key stored is the user's key.
      await db
        .insert(userKeys)
        .values({ userId, wrappedDek: key.wrapped, keyRef: key.keyRef })
        .onConflictDoNothing();
      const stored = await find(userId);
      if (!stored) throw new Error("the data key wasn't stored");
      return stored;
    },
  };
}
