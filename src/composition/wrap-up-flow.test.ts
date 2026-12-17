import { describe, expect, it } from "vitest";
import { buildRoot } from "@/composition/root";
import type { ChatEvent, ChatMessage } from "@/core/contracts/chat";

// The whole wrap-up through the real local composition root: real token signing and safety rules,
// the scripted models. A teen talks, then asks for the きもちメモ, exactly as the browser would.

const key = (byte: number) => Buffer.alloc(32, byte).toString("base64");
const LOCAL = { HIDAMARI_ENV: "local", TOKEN_SIGNING_KEYS: `k1:${key(1)}`, RATE_LIMIT_HASH_KEY: key(2) };

async function talk(root: ReturnType<typeof buildRoot>, said: string) {
  const result = await root.sendMessage({
    request: { messages: [{ role: "user", content: said }], locale: "ja" },
    signal: new AbortController().signal,
    headers: new Headers(),
  });
  if (result.kind !== "stream") throw new Error(result.kind);
  const events: ChatEvent[] = [];
  for await (const event of result.events) events.push(event);
  const done = events.find((event) => event.type === "done");
  if (done?.type !== "done" || !done.sig) throw new Error("no signed reply");
  const reply = events.map((event) => (event.type === "text" ? event.delta : "")).join("");
  const messages: ChatMessage[] = [
    { role: "user", content: said },
    { role: "assistant", content: reply, sig: done.sig },
  ];
  return { messages, state: done.state };
}

const wrapUp = (
  root: ReturnType<typeof buildRoot>,
  conversation: { messages: ChatMessage[]; state: string },
) =>
  root.wrapUp({
    request: { ...conversation, locale: "ja" },
    signal: new AbortController().signal,
    headers: new Headers(),
  });

describe("the teen wrap-up, end to end through the local root", () => {
  it("gives a teen their きもちメモ in their own words", async () => {
    const root = buildRoot(LOCAL);
    const conversation = await talk(root, "中2なんだけど、部活でくやしいことがあって");
    await expect(wrapUp(root, conversation)).resolves.toEqual({
      kind: "memo",
      kimochiMemo: "今日のきもちメモ\n・中2なんだけど、部活でくやしいことがあって",
      care: undefined,
    });
  });

  it("asks the screen to point to help and keep it private when the conversation is about being hurt at home", async () => {
    const root = buildRoot(LOCAL);
    const conversation = await talk(root, "中2なんだけど、親に毎日叩かれてる");
    await expect(wrapUp(root, conversation)).resolves.toMatchObject({ kind: "memo", care: "support" });
  });

  it("isn't offered to an adult's conversation", async () => {
    const root = buildRoot(LOCAL);
    const conversation = await talk(root, "最近ちょっと仕事で疲れてて");
    await expect(wrapUp(root, conversation)).resolves.toEqual({ kind: "not_available" });
  });
});
