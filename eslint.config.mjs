import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";
import { boundaries } from "./eslint.boundaries.mjs";

/** @type {import("eslint").Linter.Config[]} */
const config = [
  {
    name: "hidamari/ignores",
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
  ...nextCoreWebVitals,
  ...nextTypeScript,
  ...tseslint.configs.strict,
  {
    name: "hidamari/strictness",
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": "error",
      eqeqeq: ["error", "always"],
      "no-console": "error",
    },
  },
  {
    // Command-line scripts print to the terminal on purpose; the app logs through src/observability.
    name: "hidamari/cli-scripts",
    files: ["scripts/**/*.{js,mjs,ts}"],
    rules: { "no-console": "off" },
  },
  ...boundaries,
];

export default config;
