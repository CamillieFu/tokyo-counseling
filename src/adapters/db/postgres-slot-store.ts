import { sql } from "drizzle-orm";
import type { Database } from "@/adapters/db/client";
import type { Lease, SlotStore } from "@/adapters/db/leased-spend-ledger";

/** The lease's SQL (06 §8): leases are held for two minutes and renewed every one. */
export function createPostgresSlotStore(db: Database): SlotStore {
  return {
    async lease(day, slots, holder) {
      await db.execute(sql`
        INSERT INTO spend_slots (day, slot)
        SELECT ${day}::date, generate_series(0, ${slots - 1})
        ON CONFLICT DO NOTHING`);
      const { rows } = await db.execute<{ slot: number; spent_usd: string }>(sql`
        UPDATE spend_slots SET holder = ${holder}, lease_until = now() + interval '2 minutes'
        WHERE (day, slot) = (
          SELECT day, slot FROM spend_slots
          WHERE day = ${day}::date AND (holder IS NULL OR lease_until < now())
          ORDER BY spent_usd LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING slot, spent_usd`);
      const row = rows[0];
      return row ? { day, slot: row.slot, spentUsd: Number(row.spent_usd) } : null;
    },
    async renew(lease, holder) {
      const { rowCount } = await db.execute(sql`
        UPDATE spend_slots SET lease_until = now() + interval '2 minutes'
        WHERE day = ${lease.day}::date AND slot = ${lease.slot} AND holder = ${holder}`);
      return (rowCount ?? 0) > 0;
    },
    async save(lease, holder, spentUsd) {
      await db.execute(sql`
        UPDATE spend_slots SET spent_usd = GREATEST(spent_usd, ${spentUsd})
        WHERE day = ${lease.day}::date AND slot = ${lease.slot} AND holder = ${holder}`);
    },
    async release(lease: Lease, holder: string, spentUsd: number) {
      await db.execute(sql`
        UPDATE spend_slots
        SET spent_usd = GREATEST(spent_usd, ${spentUsd}), holder = NULL, lease_until = NULL
        WHERE day = ${lease.day}::date AND slot = ${lease.slot} AND holder = ${holder}`);
    },
  };
}
