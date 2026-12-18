import { describe, expect, it } from "vitest";
import { fenceGuard } from "@/core/chat/code-fence";

function stream(chunks: string[]) {
  const guard = fenceGuard();
  let shown = "";
  for (const chunk of chunks) {
    const { show, cut } = guard.push(chunk);
    shown += show;
    if (cut) return { shown, cut: true };
  }
  return { shown: shown + guard.flush(), cut: false };
}

describe("the code fence guard", () => {
  it("passes an ordinary reply through untouched, inline code included", () => {
    expect(stream(["そうなんだね。", "`ls` ってよく使うの？"])).toEqual({
      shown: "そうなんだね。`ls` ってよく使うの？",
      cut: false,
    });
  });

  it("ends the reply where a code block starts", () => {
    expect(stream(["Sure, here you go:\n", "```python\nprint('hi')\n```"])).toEqual({
      shown: "Sure, here you go:\n",
      cut: true,
    });
  });

  it("catches a fence split across chunks, without showing its first backticks", () => {
    expect(stream(["Here:\n`", "`", "`js\nalert(1)"])).toEqual({ shown: "Here:\n", cut: true });
  });

  it("catches tilde fences too", () => {
    expect(stream(["ok\n~~", "~\ncode"])).toEqual({ shown: "ok\n", cut: true });
  });

  it("shows backticks it held back when no fence follows", () => {
    expect(stream(["a ``", "b"])).toEqual({ shown: "a ``b", cut: false });
    expect(stream(["ends with `"])).toEqual({ shown: "ends with `", cut: false });
  });
});
