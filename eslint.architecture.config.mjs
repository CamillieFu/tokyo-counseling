// Only the dependency rules, run as the separately named `architecture` CI job (05 §11),
// so a boundary violation shows up on its own on the PR.
import tseslint from "typescript-eslint";
import { boundaries } from "./eslint.boundaries.mjs";

/** @type {import("eslint").Linter.Config[]} */
const config = [
  {
    ignores: [
      ".next/**",
      "out/**",
      "coverage/**",
      "node_modules/**",
      "infra/**",
      "next-env.d.ts",
      ".claude/**",
      "dist/**",
    ],
  },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser },
  },
  ...boundaries,
];

export default config;
