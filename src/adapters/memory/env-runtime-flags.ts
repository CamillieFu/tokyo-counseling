import type { RuntimeFlags } from "@/ports/runtime-flags";

/** Locally: `KILL_SWITCH=static`, fixed for the process. */
export function createEnvRuntimeFlags(killSwitch: string | undefined): RuntimeFlags {
  const on = killSwitch === "static";
  return { killSwitchOn: () => on };
}
