import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ overrideConfigFile: "eslint.architecture.config.mjs" });

async function violations(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.message);
}

describe("architecture boundaries (05 §6, ADR 0001)", () => {
  it.each<[string, string]>([
    ["src/core/memory/note.ts", 'import { z } from "zod";'],
    ["src/core/memory/note.ts", 'import { normalise } from "@/core/safety/normalise";'],
    ["src/core/safety/rules.ts", 'import { normalise } from "./normalise";'],
    [
      "src/content/support-resources.ts",
      'import { supportResourceListSchema } from "@/core/support/resource";',
    ],
    ["src/application/send-message.ts", 'import type { ChatModel } from "@/ports/chat-model";'],
    ["src/adapters/anthropic/chat-model.ts", 'import Anthropic from "@anthropic-ai/sdk";'],
    ["src/ui/chat/composer.tsx", 'import { messageSchema } from "@/core/contracts/chat";'],
    ["app/api/chat/route.ts", 'import { getRoot } from "@/composition/root";'],
    ["src/core/safety/rules.test.ts", 'import { describe } from "vitest";'],
    ["src/application/send-message.int.test.ts", 'import { describe } from "vitest";'],
  ])("allows %s to import %s", async (file, code) => {
    expect(await violations(file, code)).toEqual([]);
  });

  it.each<[string, string, string]>([
    ["src/core/memory/note.ts", 'import { createHmac } from "node:crypto";', "src/core is pure"],
    ["src/core/memory/note.ts", 'import { NextResponse } from "next/server";', "src/core is pure"],
    ["src/core/safety/rules.ts", 'import { noteSchema } from "@/core/memory/note";', "is a leaf"],
    ["src/application/send-message.ts", 'import { db } from "@/adapters/db/client";', "orchestrates core"],
    [
      "src/adapters/db/client.ts",
      'import { sendMessage } from "@/application/send-message";',
      "Adapters implement",
    ],
    ["src/ui/chat/composer.tsx", 'import { createHmac } from "node:crypto";', "UI runs in the browser"],
    ["src/ui/chat/composer.tsx", 'import { getRoot } from "@/composition/root";', "UI runs in the browser"],
    ["app/api/chat/route.ts", 'import { db } from "@/adapters/db/client";', "Routes call use cases"],
    ["middleware.ts", 'import { getRoot } from "@/composition/root";', "edge runtime"],
    ["src/content/support-resources.ts", 'import { db } from "@/adapters/db/client";', "reviewed data"],
    ["src/core/memory/note.ts", 'import { x } from "../safety/x";', "@/ alias"],
    ["src/core/safety/rules.ts", 'import { describe } from "vitest";', "is a leaf"],
    ["src/core/safety/rules.test.ts", 'import { noteSchema } from "@/core/memory/note";', "is a leaf"],
  ])("blocks %s from importing %s", async (file, code, expected) => {
    const messages = await violations(file, code);
    expect(messages.join("\n")).toContain(expected);
  });
});
