import type { ChatModel, ChatModelEvent, ChatModelInput } from "@/ports/chat-model";

// Local stand-in for Claude (05 §1), refused in production by the environment guard (ADR 0008).
// Triggers in the latest message reach paths a real model rarely shows on demand:
// [mock:refusal], [mock:max_tokens], [mock:error].

const REPLIES = {
  ja: {
    crisis: [
      "話してくれてありがとう。それだけつらい気持ちを抱えているんだね。",
      "いま、ひとりで抱えなくていいよ。画面の「話せる場所」に、すぐ話せる人たちがいるよ。",
      "よかったら、ここでもう少し聞かせてね。",
    ],
    teen: [
      "話してくれてありがとう。",
      "それは本当に大変だったね。あなたのせいじゃないよ。",
      "よかったら、もう少し聞かせて。",
    ],
    everyday: [
      ["そうなんだ。", "それは少し疲れるね。", "いま一番気になっているのは、どんなところ？"],
      ["うん、聞いてるよ。", "言葉にしてみて、どんな感じがする？"],
      ["話してくれてありがとう。", "急がなくて大丈夫。思いついたことから、ゆっくりどうぞ。"],
    ],
  },
  en: {
    crisis: [
      "Thank you for telling me. That sounds like a lot to carry.",
      " You don't have to hold this alone right now: the people under “Talk to someone” on screen are there to listen.",
      " If you'd like, tell me a little more here too.",
    ],
    teen: [
      "Thank you for telling me.",
      " That sounds really hard, and it isn't your fault.",
      " Tell me more if you want.",
    ],
    everyday: [
      ["I see.", " That sounds tiring.", " What's weighing on you most?"],
      ["I'm listening.", " How does it feel to put it into words?"],
      ["Thanks for sharing that.", " No rush. Start wherever feels easiest."],
    ],
  },
} as const;

/** Splits text into pieces of a few characters, the way a streamed reply arrives. */
export function chunk(text: string, size = 4): string[] {
  const characters = [...text];
  const pieces: string[] = [];
  for (let i = 0; i < characters.length; i += size) pieces.push(characters.slice(i, i + size).join(""));
  return pieces;
}

function replyFor(input: ChatModelInput, latest: string): string {
  const lines = REPLIES[input.language];
  if (input.flags.length > 0) return lines.crisis.join("");
  if (input.mode === "teen") return lines.teen.join("");
  // Deterministic: the same message gets the same reply, so tests and demos are repeatable.
  const pick = [...latest].length % lines.everyday.length;
  return (lines.everyday[pick] ?? lines.everyday[0]).join("");
}

export class MockUpstreamError extends Error {
  constructor() {
    super("mock upstream failure");
    this.name = "MockUpstreamError";
  }
}

export function createMockChatModel({ delayMs = 30 }: { delayMs?: number } = {}): ChatModel {
  const pause = (signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      if (delayMs === 0) return resolve();
      const timer = setTimeout(resolve, delayMs);
      signal.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
    });

  return {
    async *stream(input): AsyncGenerator<ChatModelEvent> {
      const latest = input.messages.at(-1)?.content ?? "";
      if (latest.includes("[mock:refusal]")) {
        yield { type: "stop", reason: "refusal" };
        return;
      }
      const pieces = chunk(replyFor(input, latest));
      for (const [index, delta] of pieces.entries()) {
        await pause(input.signal);
        if (index === 1 && latest.includes("[mock:error]")) throw new MockUpstreamError();
        yield { type: "text", delta };
        if (index === 2 && latest.includes("[mock:max_tokens]")) {
          yield { type: "stop", reason: "max_tokens" };
          return;
        }
      }
      yield { type: "stop", reason: "end_turn" };
    },
  };
}
