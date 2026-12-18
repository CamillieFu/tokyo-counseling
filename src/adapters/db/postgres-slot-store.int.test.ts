import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { connectDatabase } from "@/adapters/db/client";
import { createPostgresSlotStore } from "@/adapters/db/postgres-slot-store";
import { TEST_DATABASE_URL } from "@/adapters/db/test-database";

// The lease's SQL against a real Postgres (06 §8): what makes the daily bound hold across tasks.

const { db, pool } = connectDatabase(TEST_DATABASE_URL);
const store = createPostgresSlotStore(db);
const DAY = "2026-12-18";

beforeEach(async () => {
  await pool.query("TRUNCATE spend_slots");
});

afterAll(async () => {
  await pool.end();
});

describe("the spend slots in Postgres", () => {
  it("creates the day's slots once and gives two tasks different ones", async () => {
    const a = await store.lease(DAY, 2, "task-a");
    const b = await store.lease(DAY, 2, "task-b");
    expect([a?.slot, b?.slot].sort()).toEqual([0, 1]);
    expect(await store.lease(DAY, 2, "task-c")).toBeNull();
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM spend_slots WHERE day = $1", [DAY]);
    expect(rows[0].n).toBe(2);
  });

  it("gives tasks leasing at the same moment different slots, never the same one", async () => {
    const leases = await Promise.all(["a", "b", "c", "d"].map((task) => store.lease(DAY, 3, `task-${task}`)));
    const slots = leases.flatMap((lease) => (lease ? [lease.slot] : []));
    expect(slots.sort()).toEqual([0, 1, 2]);
    expect(leases.filter((lease) => lease === null)).toHaveLength(1);
  });

  it("hands a released slot on with its spend, so a restart inherits it", async () => {
    const lease = await store.lease(DAY, 1, "task-a");
    if (!lease) throw new Error("no lease");
    await store.release(lease, "task-a", 1.2345);
    expect(await store.lease(DAY, 1, "task-b")).toEqual({ day: DAY, slot: 0, spentUsd: 1.2345 });
  });

  it("reclaims a slot whose lease expired (a task that died without releasing)", async () => {
    await store.lease(DAY, 1, "task-a");
    await pool.query("UPDATE spend_slots SET lease_until = now() - interval '1 second'");
    expect(await store.lease(DAY, 1, "task-b")).toMatchObject({ slot: 0 });
  });

  it("renews only for the holder, and never lowers a slot's spend", async () => {
    const lease = await store.lease(DAY, 1, "task-a");
    if (!lease) throw new Error("no lease");
    expect(await store.renew(lease, "task-a")).toBe(true);
    expect(await store.renew(lease, "task-b")).toBe(false);
    await store.save(lease, "task-a", 2);
    await store.save(lease, "task-a", 1);
    const { rows } = await pool.query("SELECT spent_usd FROM spend_slots WHERE day = $1", [DAY]);
    expect(Number(rows[0].spent_usd)).toBe(2);
  });

  it("leases the least-spent free slot first", async () => {
    const a = await store.lease(DAY, 2, "task-a");
    const b = await store.lease(DAY, 2, "task-b");
    if (!a || !b) throw new Error("no lease");
    await store.release(a, "task-a", 3);
    await store.release(b, "task-b", 1);
    expect(await store.lease(DAY, 2, "task-c")).toMatchObject({ slot: b.slot, spentUsd: 1 });
  });
});
