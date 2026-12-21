import { z } from "zod";

// The /api/chat request and stream events (03 §4), shared by the route, the browser and tests.
// Pure zod: safe to import from client components (05 §6).

export const USER_MESSAGE_MAX_CHARS = 2_000;
export const ASSISTANT_MESSAGE_MAX_CHARS = 6_000;
export const MAX_MESSAGES = 100;
export const MAX_STATE_TOKEN_LENGTH = 2_048;

/**
 * Support contact ids, shared by the contact list, the conversation token and the stream events.
 * Sized so the worst case (every id at full length, every flag) still fits in one token.
 */
export const MAX_RESOURCE_IDS = 30;
export const RESOURCE_ID_MAX_LENGTH = 32;
export const resourceIdsSchema = z.array(z.string().min(1).max(RESOURCE_ID_MAX_LENGTH)).max(MAX_RESOURCE_IDS);

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Length in visible characters: 👨‍👩‍👧 counts as one, not eight (03 §4). */
export function graphemeLength(text: string): number {
  let count = 0;
  for (const _ of segmenter.segment(text)) count += 1;
  return count;
}

/** Marks length issues, so the route can answer 413 `too_long` instead of 400 (03 §10). */
export const TOO_LONG = "too_long";

/**
 * Raw UTF-16 units allowed per visible character. Combining marks can stack many code units on one
 * visible character, so without a raw cap "a" + 100,000 accents would count as 1 and reach Claude.
 */
const RAW_UNITS_PER_CHARACTER = 16; // a family emoji is 11; the longest common sequences stay under 16

const INVISIBLE = /[​-‍⁠﻿]/g;

const visibleText = (max: number) =>
  z
    .string()
    .refine((text) => text.length <= max * RAW_UNITS_PER_CHARACTER, {
      message: `must be at most ${max} characters`,
      params: { code: TOO_LONG },
      abort: true, // don't segment a multi-megabyte string just to reject it
    })
    .refine((text) => text.replace(INVISIBLE, "").trim().length > 0, "must not be empty")
    .refine((text) => graphemeLength(text) <= max, {
      message: `must be at most ${max} characters`,
      params: { code: TOO_LONG },
    });

/** True when a request failed only because a message was too long (→ 413, not 400). */
export function isTooLongOnly(error: z.ZodError): boolean {
  return (
    error.issues.length > 0 &&
    error.issues.every((issue) => "params" in issue && issue.params?.code === TOO_LONG)
  );
}

const userMessageSchema = z
  .object({ role: z.literal("user"), content: visibleText(USER_MESSAGE_MAX_CHARS) })
  .strict();

const assistantMessageSchema = z
  .object({
    role: z.literal("assistant"),
    content: visibleText(ASSISTANT_MESSAGE_MAX_CHARS),
    /** The server's signature on this reply; replies without a valid one aren't sent to Claude again. */
    sig: z.string().max(200).optional(),
  })
  .strict();

export const chatMessageSchema = z.discriminatedUnion("role", [userMessageSchema, assistantMessageSchema]);
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const LOCALES = ["ja", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const chatRequestSchema = z
  .object({
    messages: z
      .array(chatMessageSchema)
      .min(1)
      .max(MAX_MESSAGES)
      .superRefine((messages, ctx) => {
        messages.forEach((message, index) => {
          const expected = index % 2 === 0 ? "user" : "assistant";
          if (message.role !== expected) {
            ctx.addIssue({ code: "custom", message: `message ${index} must be from the ${expected}` });
          }
        });
        if (messages.at(-1)?.role !== "user") {
          ctx.addIssue({ code: "custom", message: "the last message must be from the user" });
        }
      }),
    state: z.string().min(1).max(MAX_STATE_TOKEN_LENGTH).optional(),
    locale: z.enum(LOCALES),
  })
  .strict();

export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** The longest きもちメモ, in characters (06 §9). */
export const KIMOCHI_MEMO_MAX_CHARS = 300;

/**
 * `POST /api/chat/wrap-up` (03 §4): the conversation so far, alternating from the person, ending with
 * either side (it usually ends with Hidamari's reply), and its token. Nothing is saved (FR13.6).
 */
export const wrapUpRequestSchema = z
  .object({
    messages: z
      .array(chatMessageSchema)
      .min(1)
      .max(MAX_MESSAGES)
      .superRefine((messages, ctx) => {
        messages.forEach((message, index) => {
          const expected = index % 2 === 0 ? "user" : "assistant";
          if (message.role !== expected) {
            ctx.addIssue({ code: "custom", message: `message ${index} must be from the ${expected}` });
          }
        });
      }),
    state: z.string().min(1).max(MAX_STATE_TOKEN_LENGTH),
    locale: z.enum(LOCALES),
  })
  .strict();
export type WrapUpRequest = z.infer<typeof wrapUpRequestSchema>;

/**
 * The teen's きもちメモ (FR13.6). `care` when the conversation was flagged, so the screen adds a fixed line
 * pointing to help (FR13.11): `danger` leads with 110/119; `support` points to people to talk to and
 * treats the memo as private (FR5.2); `friend` (someone else at risk, by the support card's rule) points
 * to an adult and keeps it open, since the memo is how they'll tell one.
 */
export const wrapUpResponseSchema = z
  .object({
    kimochiMemo: z.string().min(1).max(KIMOCHI_MEMO_MAX_CHARS),
    care: z.enum(["danger", "support", "friend"]).optional(),
  })
  .strict();
export type WrapUpResponse = z.infer<typeof wrapUpResponseSchema>;

export const CONVERSATION_MODES = ["anonymous", "signed_in", "teen"] as const;
export type ConversationMode = (typeof CONVERSATION_MODES)[number];

/** Error codes only; the client turns each into calm, translated wording (FR9, 03 §10). */
export const ERROR_CODES = [
  "invalid_request",
  "signed_out",
  /** A sensitive change (delete everything) needs a sign-in within the last 24 hours (03 §1). */
  "recent_sign_in_required",
  "forbidden_origin",
  "teen_mode",
  "not_found",
  "step_already_open",
  "too_long",
  "unsafe_note",
  "rate_limited",
  /** The day's AI budget is used up: Hidamari is resting, every contact is shown (06 §8). */
  "resting",
  /** A crisis conversation has used its share of the reserve: no reply, every contact, calm words (06 §8). */
  "resting_crisis",
  /** The kill switch is on (03 §11): no replies for anyone, every contact shown. */
  "paused",
  "upstream_unavailable",
  "internal",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

const resourceIds = resourceIdsSchema;
/**
 * `forSomeoneElse`: the concern is someone the person knows (FR5.1), not the person themselves, so
 * the card speaks to a helper and looks after them too. `gentle`: a passive wish to disappear, so the
 * card leads with people to talk to and keeps 119/110 to one small line (FR5).
 */
const supportSchema = z
  .object({
    show: z.boolean(),
    resourceIds,
    forSomeoneElse: z.literal(true).optional(),
    gentle: z.literal(true).optional(),
  })
  .strict();

export const chatEventSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("meta"),
      mode: z.enum(CONVERSATION_MODES),
      support: supportSchema,
      state: z.string(),
    })
    .strict(),
  z.object({ type: z.literal("text"), delta: z.string() }).strict(),
  z
    .object({
      type: z.literal("support"),
      resourceIds,
      forSomeoneElse: z.literal(true).optional(),
      gentle: z.literal(true).optional(),
      mode: z.enum(CONVERSATION_MODES).optional(),
      state: z.string(),
    })
    .strict(),
  z
    .object({
      type: z.literal("done"),
      sig: z.string().optional(),
      /** The reply hit its length cap mid-sentence; the client can show that it's incomplete. */
      cutOff: z.literal(true).optional(),
      state: z.string(),
    })
    .strict(),
  z.object({ type: z.literal("error"), code: z.enum(ERROR_CODES) }).strict(),
]);

export type ChatEvent = z.infer<typeof chatEventSchema>;

/**
 * Every error response (03 §10). Errors before the stream still carry support when there is any
 * (03 §11: limits never block safety), and the new `state` when the server detected something.
 */
export const errorBodySchema = z
  .object({
    error: z.object({ code: z.enum(ERROR_CODES) }).strict(),
    support: supportSchema.optional(),
    state: z.string().optional(),
  })
  .strict();
export type ErrorBody = z.infer<typeof errorBodySchema>;
