import type { Purpose, ReserveTotals } from "@/core/spend/budget";

/** Which call took from the crisis reserve, so the per-conversation, per-network and screening caps hold. */
export interface ReserveUse {
  usd: number;
  conversationId: string;
  networkKey: string | null;
  purpose: Purpose;
}

/**
 * What this task has spent today (06 §8). Production leases a daily slot in Postgres so restarts
 * can't reset it (PostgresSpendLedger, with the database in phase 2); locally it's this process's
 * memory, which the environment guard refuses in production.
 */
export interface SpendLedger {
  /** Spent so far in the current UTC day, in USD. */
  spentToday(now: Date): number;
  /** Adds a finished call's real cost, and the part of it that came from the reserve. */
  record(usd: number, now: Date, reserve?: ReserveUse): void;
  /** What the reserve has given today: to this conversation, to this network, and to screening. */
  reserveToday(now: Date, who: { conversationId: string; networkKey: string | null }): ReserveTotals;
  /**
   * The share of the day's budget (D) this task may use (06 §8): 1 with a leased slot, a tenth while the
   * database can't be reached, 0 when every slot is held by another task.
   */
  capacity(now: Date): number;
}
