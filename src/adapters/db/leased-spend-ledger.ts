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

/** How often the ledger looks after its lease: quick to retry, renewing every RENEW_MS. */
export const TICK_MS = 10_000;
export const RENEW_MS = 60_000;
/** A lease the database last confirmed longer ago than this may have expired there (it holds 120 s). */
export const LEASE_TRUST_MS = 90_000;
export const CHECKPOINT_EVERY = 10;
/** Without a lease the database may be down: a tenth of D, so a long outage can't spend a full day. */
export const UNLEASED_CAPACITY = 0.1;

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

export interface LeasedSpendLedger extends SpendLedger {
  /** Leases a slot, renews the one it has, or saves what's pending: run every TICK_MS. */
  tick(): Promise<void>;
  /** Saves and releases the slot, on shutdown; afterwards it never leases again. */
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
  /** When the database last confirmed the lease (leased or renewed). */
  let confirmedAt = 0;
  /** Spend not yet written to any slot, for its day: never dropped, written to whichever slot comes next. */
  let pending = { day: "", usd: 0 };
  let allHeld = false;
  let stopped = false;
  let records = 0;
  let running: Promise<void> | null = null;
  /** Every write to the store, in order: a checkpoint and a tick never count the same spend twice. */
  let writes: Promise<void> = Promise.resolve();
  const serially = (job: () => Promise<void>) => {
    writes = writes.then(job).catch(onError);
    return writes;
  };

  /** The lease, only while the database is known to still hold it for today. */
  const trusted = (time: Date) =>
    lease && lease.day === utcDay(time) && time.getTime() - confirmedAt < LEASE_TRUST_MS ? lease : null;
  const pendingFor = (day: string) => (pending.day === day ? pending.usd : 0);
  const total = (time: Date) => (trusted(time)?.spentUsd ?? 0) + pendingFor(utcDay(time));

  /** Writes what's pending into the slot; only what was written leaves `pending`. */
  const flush = async (held: Lease, write: (usd: number) => Promise<void>) => {
    const usd = pendingFor(held.day);
    await write(held.spentUsd + usd);
    held.spentUsd += usd;
    if (pending.day === held.day) pending = { day: held.day, usd: pending.usd - usd };
  };

  const once = async () => {
    if (stopped) return;
    const time = now();
    const day = utcDay(time);
    try {
      if (lease && lease.day !== day) {
        // A new UTC day: yesterday's slot goes back with its final spend.
        const ended = lease;
        lease = null;
        await flush(ended, (usd) => store.release(ended, holder, usd));
      }
      if (lease) {
        if (time.getTime() - confirmedAt < RENEW_MS)
          return flush(lease, (usd) => store.save(lease as Lease, holder, usd));
        if (await store.renew(lease, holder)) {
          confirmedAt = time.getTime();
          return flush(lease, (usd) => store.save(lease as Lease, holder, usd));
        }
        // Lost (expired and taken): what wasn't written stays pending, for the next slot.
        lease = null;
      }
      const leased = await store.lease(day, slots, holder);
      allHeld = leased === null;
      if (!leased) return;
      lease = leased;
      confirmedAt = time.getTime();
      await flush(leased, (usd) => store.save(leased, holder, usd));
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
      const day = utcDay(time);
      pending = { day, usd: pendingFor(day) + usd };
      records += 1;
      const held = trusted(time);
      if (held && records % CHECKPOINT_EVERY === 0) {
        void serially(() => flush(held, (sum) => store.save(held, holder, sum)));
      }
    },
    capacity(time) {
      if (stopped) return 0;
      if (trusted(time)) return 1;
      return allHeld ? 0 : UNLEASED_CAPACITY;
    },
    tick() {
      // One at a time: a slow database can't make two ticks lease two slots.
      running ??= serially(once).finally(() => {
        running = null;
      });
      return running;
    },
    async stop() {
      stopped = true;
      await serially(async () => {
        const held = lease;
        lease = null;
        if (held) await flush(held, (usd) => store.release(held, holder, usd));
      });
    },
  };
}
