import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests (05 §11, 06 §12): the production server, built and started fresh, in real mobile
// Chrome and Safari (WebKit), with the scripted mock model. Port 3100, so a dev server on 3000 is never
// reused by mistake. A second server on 3101 pretends the day's budget is spent, for the resting screens.

const PORT = 3100;
const RESTING_PORT = 3101;
const key = () => randomBytes(32).toString("base64");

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
});

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "ja-JP",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] }, testIgnore: "resting.spec.ts" },
    { name: "mobile-safari", use: { ...devices["iPhone 14"] }, testIgnore: "resting.spec.ts" },
    {
      name: "resting",
      testMatch: "resting.spec.ts",
      use: { ...devices["Pixel 7"], baseURL: `http://localhost:${RESTING_PORT}` },
    },
  ],
  // Started in order: the first builds, the second reuses that build.
  webServer: [
    {
      // The standalone server, as the image runs it (its static files are copied in, as the Dockerfile does).
      command: `npx -y pnpm@12.29.0 build && cp -R .next/static .next/standalone/.next/ && node .next/standalone/server.js`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: serverEnv(PORT),
    },
    {
      command: "node .next/standalone/server.js",
      url: `http://localhost:${RESTING_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...serverEnv(RESTING_PORT), HIDAMARI_BUDGET_PREVIEW: "all" },
    },
  ],
});
