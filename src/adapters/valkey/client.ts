import "server-only";
import { createHash } from "node:crypto";
import { Valkey } from "iovalkey";
import { RATE_LIMIT_SCRIPT, type RateLimitScript } from "@/adapters/valkey/valkey-rate-limit-store";

// The Valkey connection (05 §5: ElastiCache for Valkey in production, the compose container locally).
// It fails fast instead of queueing: a check that can't reach Valkey within a moment falls back to the
// in-memory limits (03 §11) rather than holding up someone's message.

/** How long one command may take before the check falls back to memory. */
export const COMMAND_TIMEOUT_MS = 250;
/**
 * A connection with no reply for this long is dropped and reconnected: a node that vanished without
 * closing its sockets (a failover) would otherwise leave every check waiting out its timeout.
 */
export const SOCKET_TIMEOUT_MS = 1_000;

/** A sent script, by its hash; loaded once with EVAL when the server doesn't have it yet. */
export function scriptRunner(client: Pick<Valkey, "evalsha" | "eval">, source: string): RateLimitScript {
  const sha = createHash("sha1").update(source).digest("hex");
  return {
    async run(keys, args) {
      try {
        return await client.evalsha(sha, keys.length, ...keys, ...args);
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith("NOSCRIPT")) throw error;
        return client.eval(source, keys.length, ...keys, ...args);
      }
    },
  };
}

/**
 * Connects to `url` (`redis://` locally, `rediss://` with TLS in production). Commands fail at once
 * while disconnected (no offline queue) and reconnect in the background; connection errors are
 * reported through the store's failure count, not logged here. The first check waits briefly for the
 * first connection, so a new task's first message isn't counted as an outage.
 */
export function connectValkey(url: string): { rateLimitScript: RateLimitScript; close: () => Promise<void> } {
  const client = new Valkey(url, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    commandTimeout: COMMAND_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
    connectTimeout: 2_000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });
  client.on("error", () => {
    // Counted per failed check (rate_limit_store_failure); an unhandled 'error' event would be noise.
  });
  let connected = false;
  const firstConnection = new Promise<void>((resolve) =>
    client.once("ready", () => {
      connected = true;
      resolve();
    }),
  );
  const runner = scriptRunner(client, RATE_LIMIT_SCRIPT);
  return {
    rateLimitScript: {
      async run(keys, args) {
        if (!connected) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([
            firstConnection,
            new Promise<void>((resolve) => (timer = setTimeout(resolve, COMMAND_TIMEOUT_MS))),
          ]);
          clearTimeout(timer);
        }
        return runner.run(keys, args);
      },
    },
    close: async () => {
      await client.quit().catch(() => client.disconnect());
    },
  };
}
