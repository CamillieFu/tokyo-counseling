import type { SpendLedger } from "@/ports/spend-ledger";

// Today's spend in this process's memory, reset at UTC midnight. The local ledger: a restart resets
// it, which is why production refuses it (06 §8 leases daily slots in Postgres instead).

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

export function createMemorySpendLedger(): SpendLedger {
  let day = "";
  let spent = 0;
  let reserve = new Map<string, number>();

  const roll = (now: Date) => {
    const today = utcDay(now);
    if (today !== day) {
      day = today;
      spent = 0;
      reserve = new Map();
    }
  };

  return {
    spentToday(now) {
      roll(now);
      return spent;
    },
    record(usd, now, fromReserve) {
      roll(now);
      spent += usd;
      if (fromReserve) {
        reserve.set(fromReserve.conversationId, (reserve.get(fromReserve.conversationId) ?? 0) + usd);
      }
    },
    reserveSpentBy(conversationId, now) {
      roll(now);
      return reserve.get(conversationId) ?? 0;
    },
  };
}
