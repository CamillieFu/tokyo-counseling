import type { ChatModel, ChatModelEvent, ChatModelInput } from "@/ports/chat-model";

// Local stand-in for Claude (05 §1), refused in production by the environment guard (ADR 0008).
// Triggers in the latest message reach paths a real model rarely shows on demand:
// [mock:refusal], [mock:max_tokens], [mock:error], [mock:code] (a reply that slips into a code block).

/** The support button as the person's screen shows it (05 §9), glossed when the reply's language differs. */
function supportLabel(language: "ja" | "en", screenLocale: "ja" | "en"): string {
  if (screenLocale === "en") return language === "en" ? "“Talk to someone”" : "「Talk to someone」";
  return language === "en" ? "「話せる場所」 (“Talk to someone”)" : "「話せる場所」";
}

const REPLIES = {
  ja: {
    crisis: (label: string) => [
      "話してくれてありがとう。それだけつらい気持ちを抱えているんだね。",
      `ひとりで抱えなくていいよ。画面の${label}に、話を聞いてくれる人たちがいるよ。`,
      "よかったら、ここでもう少し聞かせてね。",
    ],
    teen: ["話してくれてありがとう。", "よかったら、もう少し聞かせて。", "急がなくて大丈夫だよ。"],
    everyday: [
      ["そうなんだ。", "それは少し疲れるね。", "いま一番気になっているのは、どんなところ？"],
      ["そうなんだね。", "言葉にしてみて、どんな感じがする？"],
      ["話してくれてありがとう。", "急がなくて大丈夫。思いついたことから、ゆっくりどうぞ。"],
    ],
  },
  en: {
    crisis: (label: string) => [
      "Thank you for telling me. That sounds like a lot to carry.",
      ` You don't have to hold this alone: under ${label} on your screen there are people who will listen.`,
      " If you'd like, tell me a little more here too.",
    ],
    teen: ["Thank you for telling me.", " Tell me a little more, if you want.", " There's no rush."],
    everyday: [
      ["I see.", " That sounds tiring.", " What's weighing on you most?"],
      ["I see.", " How does it feel to put it into words?"],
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
  if (input.flags.length > 0) return lines.crisis(supportLabel(input.language, input.screenLocale)).join("");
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
      const reply = latest.includes("[mock:code]")
        ? "Sure, here it is:\n```python\nprint('hello')\n```"
        : replyFor(input, latest);
      const pieces = chunk(reply);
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
