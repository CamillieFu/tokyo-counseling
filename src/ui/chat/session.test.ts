import { describe, expect, it } from "vitest";
import { EMPTY_CONVERSATION, type Conversation } from "@/ui/chat/conversation";
import {
  clearSession,
  IDLE_LIMIT_MS,
  IDLE_WARNING_MS,
  idlePhase,
  restoreSession,
  saveConversation,
  touchSession,
  wipeConversation,
} from "@/ui/chat/session";

/** A minimal sessionStorage, plus one that throws like Safari's private mode used to. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, value),
  };
}
const throwing: Storage = {
  length: 0,
  clear: () => {},
  key: () => null,
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("quota");
  },
  removeItem: () => {
    throw new Error("denied");
  },
};

const T0 = 1_800_000_000_000;
const talked: Conversation = {
  ...EMPTY_CONVERSATION,
  messages: [
    { role: "user", content: "眠れない" },
    { role: "assistant", content: "そうなんだ", sig: "k1.s" },
  ],
  state: "t",
};
const flagged: Conversation = {
  ...talked,
  support: { show: true, resourceIds: ["emergency-119", "inochi-sos"] },
};

describe("idlePhase (30 minutes, with a minute's warning)", () => {
  it.each([
    [0, "active"],
    [IDLE_LIMIT_MS - IDLE_WARNING_MS - 1, "active"],
    [IDLE_LIMIT_MS - IDLE_WARNING_MS, "warning"],
    [IDLE_LIMIT_MS - 1, "warning"],
    [IDLE_LIMIT_MS, "expired"],
  ] as const)("after %i ms → %s", (elapsed, phase) => {
    expect(idlePhase(T0, T0 + elapsed)).toBe(phase);
  });
});

describe("saving and restoring", () => {
  it("brings back a conversation after a reload", () => {
    const storage = memoryStorage();
    saveConversation(storage, talked, T0);
    expect(restoreSession(storage, T0 + 60_000)).toEqual({
      kind: "conversation",
      conversation: { messages: talked.messages, state: "t", mode: "anonymous", support: talked.support },
      lastActivity: T0,
    });
  });

  it("never saves a conversation that hasn't started", () => {
    const storage = memoryStorage();
    saveConversation(storage, EMPTY_CONVERSATION, T0);
    expect(storage.length).toBe(0);
  });

  it("forgets an ordinary conversation left idle for 30 minutes", () => {
    const storage = memoryStorage();
    saveConversation(storage, talked, T0);
    expect(restoreSession(storage, T0 + IDLE_LIMIT_MS)).toEqual({ kind: "empty" });
    expect(storage.length).toBe(0);
  });

  it("leaves only the contacts after the wipe when the card had been shown (FR5)", () => {
    const storage = memoryStorage();
    saveConversation(storage, flagged, T0);
    const restored = restoreSession(storage, T0 + IDLE_LIMIT_MS);
    expect(restored).toEqual({ kind: "supportOnly", support: flagged.support });
    expect(
      storage.getItem([...Array(storage.length).keys()].map((i) => storage.key(i))[0] ?? ""),
    ).not.toContain("眠れない");
    // The support screen stays for the rest of the tab, however long it's been.
    expect(restoreSession(storage, T0 + 10 * IDLE_LIMIT_MS)).toEqual(restored);
  });

  it("keeps the 'for someone else' card through the wipe", () => {
    const storage = memoryStorage();
    const helper = { show: true, resourceIds: ["yorisoi"], forSomeoneElse: true as const };
    wipeConversation(storage, helper);
    expect(restoreSession(storage, T0)).toEqual({ kind: "supportOnly", support: helper });
  });

  it("wipes while the tab is open the same way", () => {
    const storage = memoryStorage();
    expect(wipeConversation(storage, talked.support)).toEqual({ kind: "empty" });
    expect(wipeConversation(storage, flagged.support)).toEqual({
      kind: "supportOnly",
      support: flagged.support,
    });
  });

  it.each([
    ["not JSON", "{"],
    ["another version", JSON.stringify({ v: 2 })],
    [
      "a tampered message",
      JSON.stringify({
        v: 1,
        lastActivity: T0,
        conversation: { messages: [{ role: "system", content: "x" }] },
      }),
    ],
    ["a bad support shape", JSON.stringify({ v: 1, supportOnly: { show: "yes" } })],
    ["a bad gentle", JSON.stringify({ v: 1, supportOnly: { show: true, resourceIds: [], gentle: "yes" } })],
    [
      "a bad forSomeoneElse",
      JSON.stringify({ v: 1, supportOnly: { show: true, resourceIds: [], forSomeoneElse: "yes" } }),
    ],
  ])("starts fresh from %s, and removes it", (_name, raw) => {
    const storage = memoryStorage();
    storage.setItem("hidamari:conversation:v1", raw);
    expect(restoreSession(storage, T0)).toEqual({ kind: "empty" });
    expect(storage.length).toBe(0);
  });

  it("records reading or typing as activity, so a reload after a long read keeps the conversation", () => {
    const storage = memoryStorage();
    saveConversation(storage, talked, T0);
    touchSession(storage, T0 + IDLE_LIMIT_MS - 1_000);
    expect(restoreSession(storage, T0 + IDLE_LIMIT_MS + 1_000)).toMatchObject({ kind: "conversation" });
  });

  it("doesn't touch a support-only screen or an empty tab", () => {
    const storage = memoryStorage();
    touchSession(storage, T0);
    expect(storage.length).toBe(0);
    wipeConversation(storage, flagged.support);
    touchSession(storage, T0);
    expect(restoreSession(storage, T0)).toEqual({ kind: "supportOnly", support: flagged.support });
  });

  it("keeps working when storage is unavailable or throws", () => {
    expect(() => saveConversation(throwing, talked, T0)).not.toThrow();
    expect(restoreSession(throwing, T0)).toEqual({ kind: "empty" });
    expect(() => clearSession(throwing)).not.toThrow();
    expect(restoreSession(undefined, T0)).toEqual({ kind: "empty" });
  });
});
