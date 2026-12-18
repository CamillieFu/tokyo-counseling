import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";
import type { SpendLedger } from "@/ports/spend-ledger";

// The fleet-wide daily bound (06 §8, ADR 0004): each UTC day has T slots in Postgres, each worth D. A
// task leases one and inherits what it already spent, so a restart, a deploy or a scale-out can't hand
// the day a fresh budget. This module is the lease's logic; `postgres-slot-store.ts` is its SQL.

/** One leased slot: which, for which day, and what it had spent when the lease began. */
export interface Lease {
  day: string;
  slot: number;
  spentUsd: number;
}

export interface SlotStore {
  /** Creates the day's slots if needed and leases the least-spent free one; null when all are held. */
  lease(day: string, slots: number, holder: string): Promise<Lease | null>;
  /** Extends the lease; false if it was lost (expired and taken by another task). */
  renew(lease: Lease, holder: string): Promise<boolean>;
  /** Records the slot's spend so far (never lowering it). */
  save(lease: Lease, holder: string, spentUsd: number): Promise<void>;
  /** Saves and gives the slot back. */
  release(lease: Lease, holder: string, spentUsd: number): Promise<void>;
}

export const RENEW_MS = 60_000;
export const CHECKPOINT_EVERY = 10;
/** Without a lease the database may be down: a tenth of D, so a long outage can't spend a full day. */
export const UNLEASED_CAPACITY = 0.1;

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

export interface LeasedSpendLedger extends SpendLedger {
  /** Leases a slot (or renews the one it has); run now and every minute. */
  tick(): Promise<void>;
  /** Saves and releases the slot, on shutdown. */
  stop(): Promise<void>;
}

export function createLeasedSpendLedger(input: {
  store: SlotStore;
  /** T: the day's slot count. */
  slots: number;
  /** This task, as the slots' holder. */
  holder: string;
  now?: () => Date;
  onError?: (error: unknown) => void;
}): LeasedSpendLedger {
  const { store, slots, holder, now = () => new Date(), onError = () => undefined } = input;
  // The reserve's caps stay per task, in memory, as before; the lease counts the day's total.
  const reserves = createMemorySpendLedger();
  let lease: Lease | null = null;
  /** Spent while holding the lease, on its day. */
  let leaseSpent = 0;
  /** Spent today before a lease was found (at a tenth of D); it joins the slot once leased. */
  let unleased = { day: "", usd: 0 };
  let allHeld = false;
  let records = 0;

  const leaseFor = (time: Date) => (lease?.day === utcDay(time) ? lease : null);
  const slotTotal = (held: Lease) => held.spentUsd + leaseSpent;
  const total = (time: Date) => {
    const held = leaseFor(time);
    return (held ? slotTotal(held) : 0) + (unleased.day === utcDay(time) ? unleased.usd : 0);
  };

  const tick = async () => {
    const time = now();
    try {
      const current = leaseFor(time);
      if (current && (await store.renew(current, holder))) {
        await store.save(current, holder, slotTotal(current));
        return;
      }
      if (lease && !current) {
        // A new UTC day: yesterday's slot goes back with its final spend.
        const ended = lease;
        lease = null;
        await store.release(ended, holder, slotTotal(ended));
      }
      lease = null;
      leaseSpent = 0;
      const day = utcDay(time);
      const leased = await store.lease(day, slots, holder);
      allHeld = leased === null;
      if (leased) {
        lease = leased;
        if (unleased.day === day) leaseSpent = unleased.usd;
        unleased = { day: "", usd: 0 };
        await store.save(leased, holder, slotTotal(leased));
      }
    } catch (error) {
      allHeld = false;
      onError(error);
    }
  };

  return {
    spentToday: total,
    reserveToday: (time, who) => reserves.reserveToday(time, who),
    record(usd, time, reserve) {
      reserves.record(usd, time, reserve);
      const held = leaseFor(time);
      if (held) {
        leaseSpent += usd;
        records += 1;
        if (records % CHECKPOINT_EVERY === 0) store.save(held, holder, slotTotal(held)).catch(onError);
        return;
      }
      const day = utcDay(time);
      unleased = { day, usd: (unleased.day === day ? unleased.usd : 0) + usd };
    },
    capacity(time) {
      if (leaseFor(time)) return 1;
      return allHeld ? 0 : UNLEASED_CAPACITY;
    },
    tick,
    async stop() {
      const held = lease;
      if (!held) return;
      lease = null;
      await store.release(held, holder, slotTotal(held));
    },
  };
}
