import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import type { RuntimeFlags } from "@/ports/runtime-flags";

export const POLL_MS = 30_000;

/**
 * The kill switch from an SSM parameter (`static` turns it on), read now and every 30 s. A failed read
 * keeps the last value: an SSM outage neither flips the switch nor stops the app.
 */
export function createPolledRuntimeFlags(
  read: () => Promise<string>,
  schedule: (poll: () => void) => void = (poll) => setInterval(poll, POLL_MS).unref(),
): RuntimeFlags & { refresh(): Promise<void> } {
  let on = false;
  const refresh = async () => {
    try {
      on = (await read()).trim() === "static";
    } catch {
      // Keep the last value.
    }
  };
  void refresh();
  schedule(() => void refresh());
  return { killSwitchOn: () => on, refresh };
}

export function ssmReader(parameterName: string, client = new SSMClient({})): () => Promise<string> {
  return async () => {
    const { Parameter } = await client.send(new GetParameterCommand({ Name: parameterName }));
    return Parameter?.Value ?? "";
  };
}
