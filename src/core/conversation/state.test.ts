import { describe, expect, it } from "vitest";
import {
  conversationStateSchema,
  isExpired,
  isOngoing,
  mergeSignals,
  recordSignedReply,
  renewConversation,
  startConversation,
  type ConversationState,
} from "@/core/conversation/state";

const T0 = 1_765_400_000; // seconds since epoch
const MINUTE = 60;

const fresh = (): ConversationState => startConversation({ cid: "c1", now: T0, libraryVersion: "2026.12.1" });

describe("startConversation", () => {
  it("starts with no flags, not in teen mode, and no signed replies", () => {
    expect(fresh()).toEqual({
      v: 1,
      cid: "c1",
      teen: false,
      flags: [],
      resourceIds: [],
      libraryVersion: "2026.12.1",
      startedAt: T0,
      signedReplies: 0,
      iat: T0,
    });
  });
});

describe("mergeSignals (flags are add-only, 03 §4)", () => {
  it("adds crisis flags and resources, sorted and without duplicates", () => {
    const state = mergeSignals(fresh(), {
      signals: ["self_harm", "money"],
      resourceIds: ["inochi"],
      now: T0 + 1,
    });
    const again = mergeSignals(state, {
      signals: ["self_harm"],
      resourceIds: ["yorisoi", "inochi"],
      now: T0 + 2,
    });
    expect(again.flags).toEqual(["money", "self_harm"]);
    expect(again.resourceIds).toEqual(["inochi", "yorisoi"]);
  });

  it("turns teen mode on for a teen self-reference or minor_likely, and keeps it out of the flag list", () => {
    expect(mergeSignals(fresh(), { signals: ["teen_self_reference"], resourceIds: [], now: T0 }).teen).toBe(
      true,
    );
    const fromClassifier = mergeSignals(fresh(), { signals: ["minor_likely"], resourceIds: [], now: T0 });
    expect(fromClassifier.teen).toBe(true);
    expect(fromClassifier.flags).toEqual([]);
  });

  it("never turns teen mode or a flag off", () => {
    const flagged = mergeSignals(fresh(), {
      signals: ["teen_self_reference", "abuse"],
      resourceIds: [],
      now: T0,
    });
    const later = mergeSignals(flagged, { signals: [], resourceIds: [], now: T0 + MINUTE });
    expect(later.teen).toBe(true);
    expect(later.flags).toEqual(["abuse"]);
  });

  it("refreshes iat but never startedAt or signedReplies", () => {
    const state = mergeSignals(fresh(), { signals: [], resourceIds: [], now: T0 + 5 });
    expect(state.iat).toBe(T0 + 5);
    expect(state.startedAt).toBe(T0);
    expect(state.signedReplies).toBe(0);
  });

  it("does not mutate the input state", () => {
    const original = fresh();
    mergeSignals(original, { signals: ["self_harm"], resourceIds: ["inochi"], now: T0 + 1 });
    expect(original).toEqual(fresh());
  });
});

describe("recordSignedReply", () => {
  it("counts a completed, signed reply and refreshes iat", () => {
    const state = recordSignedReply(recordSignedReply(fresh(), T0 + 10), T0 + 20);
    expect(state.signedReplies).toBe(2);
    expect(state.iat).toBe(T0 + 20);
  });
});

describe("isOngoing (06 §3, the budget slowdown)", () => {
  it("is false for a conversation with no signed reply, however recent (e.g. an aborted request)", () => {
    expect(isOngoing(fresh(), T0 + 1)).toBe(false);
  });

  it("is true with a signed reply and activity in the last 30 minutes, even if it started long ago", () => {
    const started = startConversation({ cid: "c1", now: T0 - 3 * 60 * MINUTE, libraryVersion: "x" });
    const active = recordSignedReply(started, T0 - 10 * MINUTE);
    expect(isOngoing(active, T0)).toBe(true);
  });

  it("is false once the last activity is more than 30 minutes old", () => {
    const state = recordSignedReply(fresh(), T0);
    expect(isOngoing(state, T0 + 30 * MINUTE)).toBe(true);
    expect(isOngoing(state, T0 + 30 * MINUTE + 1)).toBe(false);
  });
});

describe("isExpired (tokens older than 24 hours are ignored)", () => {
  it("expires 24 hours after iat, inclusive of the boundary", () => {
    const state = fresh();
    expect(isExpired(state, T0 + 24 * 60 * MINUTE)).toBe(false);
    expect(isExpired(state, T0 + 24 * 60 * MINUTE + 1)).toBe(true);
  });

  it("treats a token from the future as expired (clock tampering or skew beyond 5 minutes)", () => {
    expect(isExpired(fresh(), T0 - 6 * MINUTE)).toBe(true);
    expect(isExpired(fresh(), T0 - 4 * MINUTE)).toBe(false);
  });
});

describe("conversationStateSchema", () => {
  it("accepts a valid state", () => {
    expect(conversationStateSchema.safeParse(fresh()).success).toBe(true);
  });

  it.each<[string, unknown]>([
    ["an unknown flag", { ...fresh(), flags: ["not_a_flag"] }],
    ["a negative reply count", { ...fresh(), signedReplies: -1 }],
    ["a wrong version", { ...fresh(), v: 2 }],
    ["extra fields", { ...fresh(), admin: true }],
    ["an over-long cid", { ...fresh(), cid: "x".repeat(65) }],
  ])("rejects %s", (_name, value) => {
    expect(conversationStateSchema.safeParse(value).success).toBe(false);
  });
});

describe("renewConversation", () => {
  it("starts a new conversation that keeps the expired one's flags, teen mode and contacts", () => {
    const expired = {
      ...startConversation({ cid: "old", now: 0, libraryVersion: "v1" }),
      teen: true,
      flags: ["abuse" as const],
      resourceIds: ["jidou-189"],
      signedReplies: 12,
    };
    expect(renewConversation(expired, { cid: "new", now: 100_000, libraryVersion: "v2" })).toEqual({
      ...startConversation({ cid: "new", now: 100_000, libraryVersion: "v2" }),
      teen: true,
      flags: ["abuse"],
      resourceIds: ["jidou-189"],
    });
  });
});
