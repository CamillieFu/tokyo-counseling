import { APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import { GateClosedError } from "@/adapters/anthropic/gated";

/**
 * Why a call failed, for the failure counters: a rejected request (a 400 on a setting) must look
 * different from a slow network or a person leaving. `signal` is the call's own signal: when our own
 * deadline aborted it, the SDK reports an abort, but it was a timeout.
 */
export function failureKind(
  error: unknown,
  signal?: AbortSignal,
): { kind: string; status?: number; reason?: string } {
  if (signal?.aborted && (signal.reason as { name?: unknown } | undefined)?.name === "TimeoutError") {
    return { kind: "timeout" };
  }
  if (error instanceof GateClosedError) return { kind: "gate_closed", reason: error.reason };
  if (error instanceof APIUserAbortError) return { kind: "aborted" };
  if (error instanceof APIConnectionTimeoutError) return { kind: "timeout" };
  if (error instanceof APIError)
    return { kind: "api_error", ...(error.status ? { status: error.status } : {}) };
  if (error instanceof SyntaxError) return { kind: "invalid_output" };
  return { kind: "other" };
}
