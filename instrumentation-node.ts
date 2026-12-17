// Node.js only (imported from instrumentation.ts): build the root now and exit if production refuses it.
import { checkAtBoot } from "@/composition/boot";
import { getRoot } from "@/composition/root";

checkAtBoot({
  env: process.env,
  buildRoot: getRoot,
  exit: (code) => process.exit(code),
  log: (line) => process.stderr.write(`${line}\n`),
});
