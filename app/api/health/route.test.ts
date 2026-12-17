import { beforeEach, describe, expect, it, vi } from "vitest";

let rootFails = false;
vi.mock("@/composition/root", () => ({
  getRoot: () => {
    if (rootFails) throw new Error("Refusing to start in production: REDIS_URL is missing");
    return {};
  },
}));

const { GET } = await import("./route");

beforeEach(() => {
  rootFails = false;
});

describe("GET /api/health", () => {
  it("answers 200 when the app could serve a chat turn", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.text()).resolves.toBe("ok");
  });

  it("answers 503, with no details, when the configuration is missing or unsafe", async () => {
    rootFails = true;
    const response = GET();
    expect(response.status).toBe(503);
    await expect(response.text()).resolves.toBe("unavailable");
  });
});
