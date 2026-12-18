import { describe, expect, it, vi } from "vitest";
import {
  CHECKPOINT_EVERY,
  createLeasedSpendLedger,
  UNLEASED_CAPACITY,
  type SlotStore,
} from "@/adapters/db/leased-spend-ledger";

/** Slots in memory, behaving like the SQL: least-spent free slot first, saves never lower the spend. */
function fakeStore(failing = { now: false }) {
  const slots = new Map<string, { spent: number; holder: string | null }>();
  const key = (day: string, slot: number) => `${day}#${slot}`;
  const guard = () => {
    if (failing.now) throw new Error("database down");
  };
  const store: SlotStore & { slots: typeof slots; take(day: string, slot: number, holder: string): void } = {
    slots,
    take(day, slot, holder) {
      const row = slots.get(key(day, slot));
      if (row) row.holder = holder;
    },
    async lease(day, count, holder) {
      guard();
      for (let slot = 0; slot < count; slot += 1)
        if (!slots.has(key(day, slot))) slots.set(key(day, slot), { spent: 0, holder: null });
      const free = [...Array(count).keys()]
        .map((slot) => ({ slot, row: slots.get(key(day, slot)) }))
        .filter(({ row }) => row && row.holder === null)
        .sort((a, b) => (a.row?.spent ?? 0) - (b.row?.spent ?? 0))[0];
      if (!free?.row) return null;
      free.row.holder = holder;
      return { day, slot: free.slot, spentUsd: free.row.spent };
    },
    async renew(lease, holder) {
      guard();
      return slots.get(key(lease.day, lease.slot))?.holder === holder;
    },
    async save(lease, holder, spent) {
      guard();
      const row = slots.get(key(lease.day, lease.slot));
      if (row?.holder === holder) row.spent = Math.max(row.spent, spent);
    },
    async release(lease, holder, spent) {
      guard();
      const row = slots.get(key(lease.day, lease.slot));
      if (row?.holder === holder) Object.assign(row, { spent: Math.max(row.spent, spent), holder: null });
    },
  };
  return store;
}

const DAY1 = new Date("2026-12-18T10:00:00Z");
const DAY2 = new Date("2026-12-19T00:00:30Z");

function ledger(store: SlotStore, time = { now: DAY1 }, slots = 2, holder = "task-a") {
  const onError = vi.fn();
  return { ledger: createLeasedSpendLedger({ store, slots, holder, now: () => time.now, onError }), onError };
}

describe("the leased spend ledger (06 §8)", () => {
  it("runs on a tenth of D until it holds a slot, then on all of it", async () => {
    const { ledger: l } = ledger(fakeStore());
    expect(l.capacity(DAY1)).toBe(UNLEASED_CAPACITY);
    await l.tick();
    expect(l.capacity(DAY1)).toBe(1);
  });

  it("inherits what its slot already spent: a restart can't reset the day", async () => {
    // One slot, so the restarted task can only get the same one back (with more, it takes the least spent).
    const store = fakeStore();
    const first = ledger(store, { now: DAY1 }, 1).ledger;
    await first.tick();
    first.record(1.25, DAY1);
    await first.stop();
    const restarted = ledger(store, { now: DAY1 }, 1).ledger;
    await restarted.tick();
    expect(restarted.spentToday(DAY1)).toBe(1.25);
  });

  it("counts spend from before the lease into the slot", async () => {
    const store = fakeStore();
    const { ledger: l } = ledger(store);
    l.record(0.2, DAY1);
    await l.tick();
    expect(l.spentToday(DAY1)).toBeCloseTo(0.2);
    expect(store.slots.get("2026-12-18#0")?.spent).toBeCloseTo(0.2);
  });

  it(`checkpoints every ${CHECKPOINT_EVERY} calls, and on every renewal`, async () => {
    const store = fakeStore();
    const { ledger: l } = ledger(store);
    await l.tick();
    for (let i = 0; i < CHECKPOINT_EVERY; i += 1) l.record(0.1, DAY1);
    await vi.waitFor(() => expect(store.slots.get("2026-12-18#0")?.spent).toBeCloseTo(1));
    l.record(0.5, DAY1);
    await l.tick();
    expect(store.slots.get("2026-12-18#0")?.spent).toBeCloseTo(1.5);
  });

  it("serves nothing (capacity 0) while every slot is held, and recovers when one frees up", async () => {
    const store = fakeStore();
    const other = ledger(store, { now: DAY1 }, 1, "task-b").ledger;
    await other.tick();
    const { ledger: l } = ledger(store, { now: DAY1 }, 1);
    await l.tick();
    expect(l.capacity(DAY1)).toBe(0);
    await other.stop();
    await l.tick();
    expect(l.capacity(DAY1)).toBe(1);
  });

  it("finds a new slot when its lease was lost", async () => {
    const store = fakeStore();
    const { ledger: l } = ledger(store);
    await l.tick();
    store.take("2026-12-18", 0, "someone-else");
    await l.tick();
    expect(l.capacity(DAY1)).toBe(1);
    expect(store.slots.get("2026-12-18#1")?.holder).toBe("task-a");
  });

  it("keeps a tenth of D when the database is down, and reports it", async () => {
    const failing = { now: true };
    const { ledger: l, onError } = ledger(fakeStore(failing));
    await l.tick();
    expect(l.capacity(DAY1)).toBe(UNLEASED_CAPACITY);
    expect(onError).toHaveBeenCalled();
  });

  it("at UTC midnight, gives yesterday's slot back with its final spend and leases one for today", async () => {
    const store = fakeStore();
    const time = { now: DAY1 };
    const { ledger: l } = ledger(store, time);
    await l.tick();
    l.record(2, DAY1);
    time.now = DAY2;
    expect(l.capacity(DAY2)).toBe(UNLEASED_CAPACITY);
    expect(l.spentToday(DAY2)).toBe(0);
    await l.tick();
    expect(store.slots.get("2026-12-18#0")).toEqual({ spent: 2, holder: null });
    expect(l.capacity(DAY2)).toBe(1);
    expect(store.slots.get("2026-12-19#0")?.holder).toBe("task-a");
  });

  it("keeps the reserve's caps per task, as before", async () => {
    const { ledger: l } = ledger(fakeStore());
    await l.tick();
    l.record(0.3, DAY1, { usd: 0.3, conversationId: "c", networkKey: "n", purpose: "reply" });
    expect(l.reserveToday(DAY1, { conversationId: "c", networkKey: "n" })).toMatchObject({
      conversation: 0.3,
      network: 0.3,
    });
  });

  it("on shutdown, saves and gives its slot back", async () => {
    const store = fakeStore();
    const { ledger: l } = ledger(store);
    await l.tick();
    l.record(0.7, DAY1);
    await l.stop();
    expect(store.slots.get("2026-12-18#0")).toEqual({ spent: 0.7, holder: null });
  });
});
