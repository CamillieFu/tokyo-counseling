import type { RuntimeFlags } from "@/ports/runtime-flags";
import type { SpendLedger } from "@/ports/spend-ledger";

/** The kill switch, or no spend slot free (06 §8): either way the pages show only the contacts. */
export function pausedWhenNoSlot(
  killSwitch: RuntimeFlags,
  ledger: SpendLedger,
  now = () => new Date(),
): RuntimeFlags {
  return { killSwitchOn: () => killSwitch.killSwitchOn() || ledger.capacity(now()) === 0 };
}
