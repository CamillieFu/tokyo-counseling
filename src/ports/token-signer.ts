import type { ConversationState } from "@/core/conversation/state";

/** Signs the conversation token and each reply (06 §3). The production adapter uses HMAC-SHA256. */
export interface TokenSigner {
  /** Encodes and signs a state with the newest key. */
  issue(state: ConversationState): string;
  /**
   * Returns the state, or null for a missing, malformed, oversized, tampered or unknown-key token.
   * Expiry is a domain rule, checked by the caller with `isExpired`.
   */
  read(token: string | undefined): ConversationState | null;
  /** Signs exactly the reply text that was sent, bound to the conversation ID. */
  signReply(cid: string, text: string): string;
  verifyReply(cid: string, text: string, signature: string | undefined): boolean;
}
