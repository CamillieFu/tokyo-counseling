// Node.js only (imported from instrumentation.ts): build the root now and exit if production refuses it.
import { checkAtBoot } from "@/composition/boot";
import { getRoot } from "@/composition/root";

// Saves the day's spend and gives the slot back on shutdown (06 §8). Best effort: if the process is
// gone first, the lease simply expires after two minutes and the spend saved at the last checkpoint stands.
process.once("SIGTERM", () => {
  try {
    void getRoot().shutdown();
  } catch {
    // No root (a configuration error): nothing was leased.
  }
});

checkAtBoot({
  env: process.env,
  buildRoot: getRoot,
  exit: (code) => process.exit(code),
  log: (line) => process.stderr.write(`${line}\n`),
});
