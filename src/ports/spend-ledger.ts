/**
 * What this task has spent today (06 §8). Production leases a daily slot in Postgres so restarts
 * can't reset it (PostgresSpendLedger, with the database in phase 2); locally it's this process's
 * memory, which the environment guard refuses in production.
 */
export interface SpendLedger {
  /** Spent so far in the current UTC day, in USD. */
  spentToday(now: Date): number;
  /** Adds a call's cost; `fromReserve` tracks what a crisis conversation took from the reserve. */
  record(usd: number, now: Date, reserve?: { conversationId: string }): void;
  /** What one conversation has taken from the crisis reserve today. */
  reserveSpentBy(conversationId: string, now: Date): number;
}
