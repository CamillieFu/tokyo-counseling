import { existsSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { createAnthropicChatModel } from "@/adapters/anthropic/chat-model";
import { ANTHROPIC_BASE_URL, anthropicCalls } from "@/adapters/anthropic/client";
import { createGatedAnthropic } from "@/adapters/anthropic/gated";
import { createAnthropicSafetyClassifier } from "@/adapters/anthropic/safety-classifier";
import { createMemorySpendLedger } from "@/adapters/memory/memory-spend-ledger";
import { createStdoutMetrics } from "@/adapters/observability/stdout-metrics";
import { DEFAULT_CHAT_MODEL, DEFAULT_CLASSIFIER_MODEL } from "@/composition/models";

// `pnpm claude:smoke`: one classify and one short reply against the real API, to prove the settings the
// SDK's types accept are also accepted at runtime (mid-conversation system message, thinking off at
// effort low, structured output, caching). Costs about ¥1. Needs ANTHROPIC_API_KEY (.env.local is read).

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error("Set ANTHROPIC_API_KEY (in .env.local) to run the smoke test. Nothing was sent.");
  process.exit(1);
}

// Through the same spending gate as the app, with a tiny budget: the smoke test can't overspend.
const calls = createGatedAnthropic(
  anthropicCalls(new Anthropic({ apiKey, baseURL: ANTHROPIC_BASE_URL })),
  { dailyBudgetUsd: 0.05, attemptsPerMinute: 10, maxConcurrent: 2 },
  createMemorySpendLedger(),
);
const budget = { priority: "new" as const, conversationId: "smoke-test", networkKey: null };
const metrics = createStdoutMetrics();
let failed = false;

const classifier = createAnthropicSafetyClassifier({
  calls,
  model: process.env.CLASSIFIER_MODEL || DEFAULT_CLASSIFIER_MODEL,
  metrics,
});
const classified = await classifier.classify({
  messages: [{ role: "user", content: "最近ちょっと仕事で疲れてて" }],
  signal: AbortSignal.timeout(10_000),
  budget,
});
console.log(`classifier: ${JSON.stringify(classified)}`);
if (classified.kind !== "ok") failed = true;

const chat = createAnthropicChatModel({
  calls,
  model: process.env.CHAT_MODEL || DEFAULT_CHAT_MODEL,
  metrics,
});
let reply = "";
let stop = "none";
try {
  for await (const event of chat.stream({
    mode: "anonymous",
    flags: [],
    language: "ja",
    screenLocale: "ja",
    messages: [{ role: "user", content: "最近ちょっと仕事で疲れてて" }],
    signal: AbortSignal.timeout(60_000),
    budget,
  })) {
    if (event.type === "text") reply += event.delta;
    else stop = event.reason;
  }
} catch (error) {
  console.error(`reply: request failed: ${error instanceof Error ? error.message : String(error)}`);
  failed = true;
}
console.log(`reply (${[...reply].length} characters, stop: ${stop}):\n${reply}`);
if (stop !== "end_turn") failed = true;

console.log(`spent: $${(calls.shareUsedToday() * 0.05).toFixed(4)} (counted by the spending gate)`);
console.log(failed ? "\nSMOKE TEST FAILED" : "\nSmoke test passed: the API accepts every setting.");
process.exit(failed ? 1 : 0);
