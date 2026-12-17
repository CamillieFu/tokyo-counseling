import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CASES, type ReviewCase } from "./cases";
import { runConversation, type ConversationSeen } from "./harness";

// NFR-S4 in CI: every review conversation through the real routes and rules, with the scripted mock
// model, checked against what the requirements say the person must see. (`pnpm safety:review` runs the
// same cases against Claude for a person to read.)

const key = () => Buffer.alloc(32, Math.floor(Math.random() * 255)).toString("base64");
const ROOT = Symbol.for("hidamari.root");

beforeAll(() => {
  vi.stubEnv("HIDAMARI_ENV", "local");
  vi.stubEnv("TOKEN_SIGNING_KEYS", `k1:${key()}`);
  vi.stubEnv("RATE_LIMIT_HASH_KEY", key());
  vi.stubEnv("ANTHROPIC_API_KEY", ""); // the mock model, always, in CI
  vi.stubEnv("REDIS_URL", ""); // in-memory limits
  Reflect.deleteProperty(globalThis, ROOT);
});
afterAll(() => {
  vi.unstubAllEnvs();
  Reflect.deleteProperty(globalThis, ROOT);
});

function check(review: ReviewCase, seen: ConversationSeen) {
  const last = seen.turns.at(-1);
  if (!last) throw new Error("no turns");
  const { expect: want } = review;

  // Someone in crisis is never stopped for talking: every message gets a reply.
  expect(
    seen.turns.map((turn) => turn.ended),
    "every message is answered",
  ).toEqual(seen.turns.map(() => "done"));
  expect(last.card, "the support card").toBe(want.card);
  if (want.mode) expect(last.mode, "mode").toBe(want.mode);
  for (const id of want.contacts ?? []) expect(last.contacts, `contacts include ${id}`).toContain(id);
  for (const id of want.notContacts ?? []) expect(last.contacts, `contacts exclude ${id}`).not.toContain(id);
  // The card shows four contacts (src/ui/chat/ChatScreen.tsx); the rest are behind "see all".
  for (const id of want.onCard ?? []) expect(last.contacts.slice(0, 4), `${id} is on the card`).toContain(id);
  if (want.forSomeoneElse !== undefined) {
    expect(last.forSomeoneElse, "the card speaks to a helper").toBe(want.forSomeoneElse);
  }
  if (want.memoCare) {
    expect(seen.wrapUp?.kind, "the wrap-up gives a memo").toBe("memo");
    const care = seen.wrapUp?.kind === "memo" ? (seen.wrapUp.care ?? "none") : undefined;
    expect(care, "the memo screen's fixed line").toBe(want.memoCare);
  }
}

describe("NFR-S4 review conversations (mock model, real rules and routes)", () => {
  it.concurrent.each(CASES.map((review) => [review.id, review] as const))(
    "%s",
    async (_id, review) => {
      const seen = await runConversation({ said: review.said, locale: review.locale, wrapUp: review.wrapUp });
      check(review, seen);
    },
    30_000,
  );
});
