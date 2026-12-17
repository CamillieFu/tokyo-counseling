import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests (05 §11, 06 §12): the production server, built and started fresh, in real mobile
// Chrome and Safari (WebKit), with the scripted mock model. Port 3100, so a dev server on 3000 is never
// reused by mistake.

const PORT = 3100;
const key = () => randomBytes(32).toString("base64");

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
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
    { name: "mobile-safari", use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    // The standalone server, as the image runs it (its static files are copied in, as the Dockerfile does).
    command: `npx -y pnpm@12.29.0 build && cp -R .next/static .next/standalone/.next/ && node .next/standalone/server.js`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      PORT: String(PORT),
      HOSTNAME: "127.0.0.1",
      NODE_ENV: "production",
      HIDAMARI_ENV: "local",
      PUBLIC_ORIGIN: `http://localhost:${PORT}`,
      // Throwaway keys for this run; no model key, so the scripted mock always answers.
      TOKEN_SIGNING_KEYS: `k1:${key()}`,
      RATE_LIMIT_HASH_KEY: key(),
      ANTHROPIC_API_KEY: "",
      REDIS_URL: "",
    },
  },
});
