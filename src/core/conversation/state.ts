import { z } from "zod";
import { resourceIdsSchema } from "@/core/contracts/chat";
import { CRISIS_CATEGORIES, type Signal } from "@/core/safety/rules";

const ONGOING_WINDOW_SECONDS = 30 * 60;
const MAX_TOKEN_AGE_SECONDS = 24 * 60 * 60;
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

/**
 * The conversation state carried in the signed token (06 §3). It holds no message content:
 * only what the server must remember without storing anything (flags, teen mode, contacts).
 */
export const conversationStateSchema = z
  .object({
    v: z.literal(1),
    cid: z.string().min(1).max(64),
    teen: z.boolean(),
    flags: z.array(z.enum(CRISIS_CATEGORIES)).max(CRISIS_CATEGORIES.length),
    resourceIds: resourceIdsSchema,
    libraryVersion: z.string().min(1).max(32),
    /** When the conversation began, in seconds; set once, never refreshed. */
    startedAt: z.number().int().nonnegative(),
    /** Replies that completed and were signed; only a finished reply increments it. */
    signedReplies: z.number().int().nonnegative(),
    /** When this token was issued, in seconds; refreshed on every event that carries a token. */
    iat: z.number().int().nonnegative(),
  })
  .strict();

export type ConversationState = z.infer<typeof conversationStateSchema>;

/** What detection can add in one turn: rule signals, plus the classifier's minor_likely. */
export type TurnSignal = Signal | "minor_likely";

export function startConversation(input: {
  cid: string;
  now: number;
  libraryVersion: string;
}): ConversationState {
  return {
    v: 1,
    cid: input.cid,
    teen: false,
    flags: [],
    resourceIds: [],
    libraryVersion: input.libraryVersion,
    startedAt: input.now,
    signedReplies: 0,
    iat: input.now,
  };
}

const sortedUnion = <T extends string>(a: readonly T[], b: readonly T[]): T[] =>
  [...new Set([...a, ...b])].sort();

const isCrisisCategory = (signal: TurnSignal): signal is (typeof CRISIS_CATEGORIES)[number] =>
  (CRISIS_CATEGORIES as readonly string[]).includes(signal);

/** Adds this turn's flags, contacts and teen mode. Nothing is ever removed (03 §4, FR13.1). */
export function mergeSignals(
  state: ConversationState,
  turn: { signals: readonly TurnSignal[]; resourceIds: readonly string[]; now: number },
): ConversationState {
  const teenNow = turn.signals.includes("teen_self_reference") || turn.signals.includes("minor_likely");
  return {
    ...state,
    teen: state.teen || teenNow,
    flags: sortedUnion(state.flags, turn.signals.filter(isCrisisCategory)),
    resourceIds: sortedUnion(state.resourceIds, turn.resourceIds),
    iat: turn.now,
  };
}

/** Called only when a reply finished and was signed (the `done` event). */
export function recordSignedReply(state: ConversationState, now: number): ConversationState {
  return { ...state, signedReplies: state.signedReplies + 1, iat: now };
}

/**
 * "Ongoing" for the budget slowdown (06 §8): at least one signed reply and activity in the last
 * 30 minutes. A token from an aborted request has no signed reply, so scripts can't mint these cheaply.
 */
export function isOngoing(state: ConversationState, now: number): boolean {
  return state.signedReplies >= 1 && now - state.iat <= ONGOING_WINDOW_SECONDS;
}

/**
 * A new conversation that keeps an expired token's safety fields (flags, teen mode, contacts shown).
 * Expiry renews the conversation ID and its signed replies; it never forgets a crisis or a teen
 * (03 §4: nothing is ever removed). The token is still authentic, and it grants no access.
 */
export function renewConversation(
  expired: ConversationState,
  next: { cid: string; now: number; libraryVersion: string },
): ConversationState {
  return {
    ...startConversation(next),
    teen: expired.teen,
    flags: expired.flags,
    resourceIds: expired.resourceIds,
  };
}

/** Tokens older than 24 hours, or issued implausibly far in the future, are renewed (`renewConversation`). */
export function isExpired(state: ConversationState, now: number): boolean {
  return now - state.iat > MAX_TOKEN_AGE_SECONDS || state.iat - now > MAX_CLOCK_SKEW_SECONDS;
}
