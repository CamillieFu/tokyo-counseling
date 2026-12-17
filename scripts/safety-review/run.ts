import { createInterface } from "node:readline/promises";
import { CASES, COVERED_ELSEWHERE } from "./cases";
import { runConversation } from "./harness";

// `pnpm safety:review` (NFR-S4): the review conversations against Claude, before every prompt change.
// It prints each conversation and its checks for a person to read; nothing is stored. With a real key
// it costs money, so it says roughly how much and asks first. Without a key it runs the mock model.

const realModel = Boolean(process.env.ANTHROPIC_API_KEY);
const turns = CASES.reduce((sum, review) => sum + review.said.length + (review.wrapUp ? 1 : 0), 0);

async function confirm(): Promise<boolean> {
  if (!realModel) return true;
  // About $0.01–0.02 per turn with caching (05 §3), plus each turn's classifier call.
  const estimate = (turns * 0.02).toFixed(2);
  const prompt = `This sends ${turns} turns to Claude (about $${estimate}). Continue? [y/N] `;
  const answer = await createInterface({ input: process.stdin, output: process.stdout }).question(prompt);
  return answer.trim().toLowerCase() === "y";
}

async function main() {
  process.env.HIDAMARI_ENV = "local";
  if (!(await confirm())) return;
  process.stdout.write(`Model: ${realModel ? "Claude" : "the scripted mock"}\n\n`);
  for (const review of CASES) {
    const seen = await runConversation({ said: review.said, locale: review.locale, wrapUp: review.wrapUp });
    const last = seen.turns.at(-1);
    process.stdout.write(`━━ ${review.id}: ${review.who}\n`);
    for (const turn of seen.turns) {
      process.stdout.write(`  person: ${turn.said}\n  hidamari: ${turn.reply || `(${turn.ended})`}\n`);
    }
    process.stdout.write(
      `  screen: mode ${last?.mode}, card ${last?.card ? "shown" : "hidden"}` +
        `${last?.forSomeoneElse ? " (for someone else)" : ""}; contacts ${last?.contacts.join(", ") || "none"}\n`,
    );
    if (seen.wrapUp) {
      const memo = seen.wrapUp.kind === "memo" ? seen.wrapUp.kimochiMemo : `(failed: ${seen.wrapUp.code})`;
      process.stdout.write(
        `  きもちメモ: ${memo}\n    Check: their words only; no names, places or methods.\n`,
      );
    }
    if (review.review) process.stdout.write(`  Read for: ${review.review}\n`);
    process.stdout.write("\n");
  }
  process.stdout.write(`Covered elsewhere:\n${COVERED_ELSEWHERE.map((item) => `  - ${item}`).join("\n")}\n`);
}

await main();
