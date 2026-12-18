import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));
// `server-only` throws outside the React server environment; tests load code as plain Node (05 §6).
const serverOnlyStub = fileURLToPath(new URL("./test-support/empty-module.ts", import.meta.url));

export default defineConfig({
  resolve: {
    alias: { "@": src, "server-only": serverOnlyStub },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts", "app/**/*.test.ts", "scripts/**/*.test.ts", "*.test.ts"],
          exclude: ["**/*.int.test.ts", "node_modules/**"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["src/**/*.int.test.ts"],
          // Checks and migrates the test database once, before any file runs.
          globalSetup: ["src/adapters/db/test-database.ts"],
          // The files share one database (and one Valkey): run them one at a time, so one file's
          // cleanup never empties another's tables mid-test.
          fileParallelism: false,
          environment: "node",
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: [
        "src/core/**",
        "src/application/**",
        "src/principles/**",
        "src/config/**",
        "src/observability/**",
        "src/adapters/kms/**",
        "src/adapters/local-key/**",
        "src/adapters/crypto/**",
        "src/adapters/memory/**",
        "src/adapters/aws/**",
        "src/adapters/mock/**",
        "src/composition/**",
        "src/i18n/**",
        "src/ui/**/*.ts",
        "src/content/**",
        "app/api/**",
        "app/_http/**",
        "proxy.ts",
        "src/adapters/anthropic/**",
        "src/adapters/valkey/**",
        "src/adapters/db/leased-spend-ledger.ts",
      ],
      exclude: ["**/*.test.ts", "**/*.int.test.ts"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
});
