import type { SpendLedger } from "@/ports/spend-ledger";

// Today's spend in this process's memory, reset at UTC midnight. The local ledger: a restart resets
// it, which is why production refuses it (06 §8 leases daily slots in Postgres instead).

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

export function createMemorySpendLedger(): SpendLedger {
  let day = "";
  let spent = 0;
  let screening = 0;
  let byConversation = new Map<string, number>();
  let byNetwork = new Map<string, number>();
  let screeningByNetwork = new Map<string, number>();

  const roll = (now: Date) => {
    const today = utcDay(now);
    if (today !== day) {
      day = today;
      spent = 0;
      screening = 0;
      byConversation = new Map();
      byNetwork = new Map();
      screeningByNetwork = new Map();
    }
  };
  const add = (totals: Map<string, number>, key: string, usd: number) =>
    totals.set(key, (totals.get(key) ?? 0) + usd);

  return {
    spentToday(now) {
      roll(now);
      return spent;
    },
    record(usd, now, reserve) {
      roll(now);
      spent += usd;
      if (!reserve || reserve.usd <= 0) return;
      if (reserve.purpose === "screening") {
        screening += reserve.usd;
        if (reserve.networkKey !== null) add(screeningByNetwork, reserve.networkKey, reserve.usd);
        return;
      }
      add(byConversation, reserve.conversationId, reserve.usd);
      if (reserve.networkKey !== null) add(byNetwork, reserve.networkKey, reserve.usd);
    },
    capacity: () => 1,
    reserveToday(now, who) {
      roll(now);
      return {
        conversation: byConversation.get(who.conversationId) ?? 0,
        network: who.networkKey === null ? 0 : (byNetwork.get(who.networkKey) ?? 0),
        screening,
        networkScreening: who.networkKey === null ? 0 : (screeningByNetwork.get(who.networkKey) ?? 0),
      };
    },
  };
}
