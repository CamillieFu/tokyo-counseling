import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests (05 §11, 06 §12): the production server, built and started fresh, in real mobile
// Chrome and Safari (WebKit), with the scripted mock model. Port 3100, so a dev server on 3000 is never
// reused by mistake. More servers run the same build in other states: the day's budget spent
// (HIDAMARI_BUDGET_PREVIEW, with and without the crisis reserve), and the kill switch on. With
// E2E_DATABASE_URL set (CI's Postgres service), one more runs accounts with the test sign-in.

const PORT = 3100;
const ACCOUNTS_SPEC = "accounts.spec.ts";
const key = () => randomBytes(32).toString("base64");
const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL;

interface Variant {
  name: string;
  port: number;
  spec: string;
  env: Record<string, string>;
}
const VARIANTS: Variant[] = [
  { name: "resting-all", port: 3101, spec: "resting.spec.ts", env: { HIDAMARI_BUDGET_PREVIEW: "all" } },
  {
    name: "resting-shared",
    port: 3102,
    spec: "resting-shared.spec.ts",
    env: { HIDAMARI_BUDGET_PREVIEW: "shared" },
  },
  { name: "kill-switch", port: 3103, spec: "kill-switch.spec.ts", env: { KILL_SWITCH: "static" } },
  ...(E2E_DATABASE_URL
    ? [
        {
          name: "accounts",
          port: 3104,
          spec: ACCOUNTS_SPEC,
          env: {
            DATABASE_URL: E2E_DATABASE_URL,
            HIDAMARI_DEV_LOGIN: "1",
            SUBJECT_HASH_KEY: key(),
            LOCAL_DATA_KEY: key(),
          },
        },
      ]
    : []),
];
const PHONES = { chrome: devices["Pixel 7"], safari: devices["iPhone 14"] };

const serverEnv = (port: number) => ({
  PORT: String(port),
  HOSTNAME: "127.0.0.1",
  NODE_ENV: "production",
  HIDAMARI_ENV: "local",
  PUBLIC_ORIGIN: `http://localhost:${port}`,
  // Throwaway keys for this run; no model key, so the scripted mock always answers.
  TOKEN_SIGNING_KEYS: `k1:${key()}`,
  RATE_LIMIT_HASH_KEY: key(),
  ANTHROPIC_API_KEY: "",
  REDIS_URL: "",
  // No accounts unless a variant asks: a DATABASE_URL in the shell must not change the chat tests.
  DATABASE_URL: "",
  HIDAMARI_DEV_LOGIN: "",
});

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  // Migrates and empties the accounts database, when there is one.
  globalSetup: "./tests/e2e/accounts-database.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "ja-JP",
    trace: "retain-on-failure",
  },
  projects: [
    ...Object.entries(PHONES).map(([phone, device]) => ({
      name: `mobile-${phone}`,
      use: device,
      testIgnore: [...VARIANTS.map(({ spec }) => spec), ACCOUNTS_SPEC],
    })),
    ...VARIANTS.flatMap(({ name, port, spec }) =>
      Object.entries(PHONES).map(([phone, device]) => ({
        name: `${name}-${phone}`,
        testMatch: spec,
        use: { ...device, baseURL: `http://localhost:${port}` },
        // Both phones share the one test identity, so Safari's accounts run waits for Chrome's.
        dependencies: spec === ACCOUNTS_SPEC && phone === "safari" ? [`${name}-chrome`] : [],
      })),
    ),
  ],
  // Started in order: the first builds, the variant servers reuse that build.
  webServer: [
    {
      // The standalone server, as the image runs it (its static files are copied in, as the Dockerfile does).
      command: `npx -y pnpm@12.29.0 build && cp -R .next/static .next/standalone/.next/ && node .next/standalone/server.js`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: serverEnv(PORT),
    },
    ...VARIANTS.map(({ port, env }) => ({
      command: "node .next/standalone/server.js",
      url: `http://localhost:${port}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...serverEnv(port), ...env },
    })),
  ],
});
