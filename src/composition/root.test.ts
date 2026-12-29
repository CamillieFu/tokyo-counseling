import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRoot, clientAddress, getRoot } from "@/composition/root";
import { ConfigurationError } from "@/config/environment";
import type { ChatEvent } from "@/core/contracts/chat";

const key = (byte: number) => Buffer.alloc(32, byte).toString("base64");
const LOCAL = { HIDAMARI_ENV: "local", TOKEN_SIGNING_KEYS: `k1:${key(1)}`, RATE_LIMIT_HASH_KEY: key(2) };

async function events(root: ReturnType<typeof buildRoot>, content: string) {
  const result = await root.sendMessage({
    request: { messages: [{ role: "user", content }], locale: "ja" },
    signal: new AbortController().signal,
    headers: new Headers(),
  });
  if (result.kind !== "stream") throw new Error(result.kind);
  const collected: ChatEvent[] = [];
  for await (const event of result.events) collected.push(event);
  return collected;
}

describe("buildRoot", () => {
  it("wires the local adapters end to end: a crisis message gets the real support contacts", async () => {
    const collected = await events(buildRoot(LOCAL), "もう死にたい");
    expect(collected[0]).toMatchObject({ type: "meta", support: { show: true } });
    const first = collected[0];
    expect(first?.type === "meta" && first.support.resourceIds.slice(0, 2)).toEqual([
      "emergency-119",
      "police-110",
    ]);
    expect(collected.at(-1)).toMatchObject({ type: "done", sig: expect.stringMatching(/^k1\./) });
  });

  it("uses Claude for replies and the classifier when a key is set, without calling it at startup", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(() => buildRoot({ ...LOCAL, ANTHROPIC_API_KEY: "sk-ant-test" })).not.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    const error = (() => {
      try {
        buildRoot({ ...LOCAL, HIDAMARI_ENV: undefined, ANTHROPIC_API_KEY: "sk-ant-test" });
      } catch (caught) {
        return caught;
      }
      return undefined;
    })();
    // Production still refuses (memory rate limits, local keys), but no longer for the models.
    expect((error as ConfigurationError).problems).not.toContain("the mock chat model is configured");
    expect((error as ConfigurationError).problems).not.toContain("the mock safety classifier is configured");
    expect((error as ConfigurationError).problems).toContain(
      "AI spend would be counted in memory (resets on restart)",
    );
  });

  it("refuses to start in production with the local adapters, listing every problem (ADR 0008)", () => {
    const error = (() => {
      try {
        buildRoot({ ...LOCAL, HIDAMARI_ENV: undefined });
      } catch (caught) {
        return caught;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(ConfigurationError);
    expect((error as ConfigurationError).problems).toEqual(
      expect.arrayContaining([
        "the mock chat model is configured",
        "the mock safety classifier is configured",
      ]),
    );
  });

  it.each(["true", "1", "ALL"])(
    "refuses a budget preview it doesn't know, instead of quietly ignoring it: %s",
    (value) => {
      expect(() => buildRoot({ ...LOCAL, HIDAMARI_BUDGET_PREVIEW: value })).toThrow(
        /HIDAMARI_BUDGET_PREVIEW must be one of: shared, all/,
      );
    },
  );

  it.each(["0", "-1", "lots"])("refuses a budget setting that isn't a positive number: %s", (value) => {
    expect(() =>
      buildRoot({ ...LOCAL, ANTHROPIC_API_KEY: "sk-ant-test", ANTHROPIC_MONTHLY_BUDGET_USD: value }),
    ).toThrow(/ANTHROPIC_MONTHLY_BUDGET_USD must be a positive number/);
  });

  it.each([
    ["ANTHROPIC_MAX_CONCURRENT", "2", 3],
    ["ANTHROPIC_MAX_CONCURRENT", "4.5", 3],
    ["ANTHROPIC_ATTEMPTS_PER_MIN", "19", 20],
    ["ANTHROPIC_MAX_TASKS", "0", 1],
  ])("refuses %s=%s, which would refuse every call that isn't a crisis", (name, value, min) => {
    expect(() => buildRoot({ ...LOCAL, ANTHROPIC_API_KEY: "sk-ant-test", [name]: value })).toThrow(
      `${name} must be a whole number of at least ${min}`,
    );
  });

  it("accepts the smallest gate limits that still leave room for everyone", () => {
    expect(() =>
      buildRoot({
        ...LOCAL,
        ANTHROPIC_API_KEY: "sk-ant-test",
        ANTHROPIC_MAX_CONCURRENT: "3",
        ANTHROPIC_ATTEMPTS_PER_MIN: "20",
      }),
    ).not.toThrow();
  });

  it.each(["https://hidamari.example/", "https://hidamari.example/app", "not a url"])(
    "refuses a PUBLIC_ORIGIN that isn't exactly an origin: %s",
    (value) => {
      expect(() => buildRoot({ ...LOCAL, PUBLIC_ORIGIN: value })).toThrow();
    },
  );

  it.each(["TOKEN_SIGNING_KEYS", "RATE_LIMIT_HASH_KEY"])("says how to fix a missing %s locally", (name) => {
    expect(() => buildRoot({ ...LOCAL, [name]: undefined })).toThrow(/pnpm setup:local/);
  });

  describe("the data keys (06 §2)", () => {
    // The pool connects lazily: nothing here reaches a database.
    const WITH_ACCOUNTS = {
      ...LOCAL,
      DATABASE_URL: "postgres://nobody@127.0.0.1:1/none",
      SUBJECT_HASH_KEY: key(3),
    };

    it("needs LOCAL_DATA_KEY for accounts without KMS, and says how to make one", () => {
      expect(() => buildRoot(WITH_ACCOUNTS)).toThrow(/LOCAL_DATA_KEY is missing.*pnpm setup:local/);
      expect(buildRoot({ ...WITH_ACCOUNTS, LOCAL_DATA_KEY: key(4) }).accounts).not.toBeNull();
      expect(() => buildRoot({ ...WITH_ACCOUNTS, LOCAL_DATA_KEY: "c2hvcnQ=" })).toThrow(
        "LOCAL_DATA_KEY must be 32 bytes",
      );
    });

    it("uses KMS when KMS_KEY_ID is set, which is what lets production start", () => {
      expect(buildRoot({ ...WITH_ACCOUNTS, KMS_KEY_ID: "alias/hidamari-data" }).accounts).not.toBeNull();
      const problems = (env: Record<string, string | undefined>) => {
        try {
          buildRoot({ ...env, HIDAMARI_ENV: undefined });
        } catch (caught) {
          return (caught as ConfigurationError).problems;
        }
        return [];
      };
      expect(problems(LOCAL)).toContain("the local key provider is configured");
      expect(problems({ ...LOCAL, KMS_KEY_ID: "alias/hidamari-data" })).not.toContain(
        "the local key provider is configured",
      );
      expect(problems({ ...LOCAL, KMS_KEY_ID: "alias/hidamari-data" })).not.toContain(
        "LOCAL_DATA_KEY is set",
      );
      expect(problems({ ...LOCAL, KMS_KEY_ID: "alias/hidamari-data", LOCAL_DATA_KEY: key(4) })).toContain(
        "LOCAL_DATA_KEY is set",
      );
    });

    it("needs no data key without a database: anonymous chats store nothing", () => {
      expect(buildRoot(LOCAL).accounts).toBeNull();
    });
  });

  it("skips the network limit for an unidentifiable network instead of sharing one bucket", async () => {
    // Locally the address is always 127.0.0.1; exercise the "unknown" path through the production
    // address rules: a request with no CloudFront header can't be told apart from anyone else's.
    expect(clientAddress("production", new Headers())).toBe("unknown");
  });

  it("offers support for a rejected request from whatever body arrived", () => {
    const root = buildRoot(LOCAL);
    const crisis = root.supportForRejected({ messages: [{ role: "user", content: "死にたい" }] }, "ja");
    expect(crisis.show).toBe(true);
    expect(crisis.resourceIds.slice(0, 2)).toEqual(["emergency-119", "police-110"]);
    expect(root.supportForRejected(undefined, "ja")).toEqual({
      show: true,
      resourceIds: ["emergency-119", "police-110", "inochi-sos"],
    });
  });

  it("accepts only its own origin, and PUBLIC_ORIGIN when set", () => {
    const root = buildRoot(LOCAL);
    expect(root.isAllowedOrigin("http://localhost:3000", "http://localhost:3000/api/chat")).toBe(true);
    expect(root.isAllowedOrigin("https://evil.example", "http://localhost:3000/api/chat")).toBe(false);
    expect(root.isAllowedOrigin(null, "http://localhost:3000/api/chat")).toBe(false);
    const blank = buildRoot({ ...LOCAL, PUBLIC_ORIGIN: "" });
    expect(blank.isAllowedOrigin("http://localhost:3000", "http://localhost:3000/api/chat")).toBe(true);
    const behindProxy = buildRoot({ ...LOCAL, PUBLIC_ORIGIN: "https://hidamari.example" });
    expect(behindProxy.isAllowedOrigin("https://hidamari.example", "http://10.0.0.5/api/chat")).toBe(true);
  });
});

describe("clientAddress", () => {
  it("trusts only CloudFront's viewer address in production, never X-Forwarded-For", () => {
    const headers = new Headers({
      "cloudfront-viewer-address": "203.0.113.7:443",
      "x-forwarded-for": "198.51.100.1",
    });
    expect(clientAddress("production", headers)).toBe("203.0.113.7");
    expect(clientAddress("production", new Headers({ "x-forwarded-for": "198.51.100.1" }))).toBe("unknown");
  });

  it("treats every local request as one network", () => {
    expect(clientAddress("local", new Headers({ "cloudfront-viewer-address": "203.0.113.7:443" }))).toBe(
      "127.0.0.1",
    );
  });
});

describe("getRoot", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(globalThis, Symbol.for("hidamari.root"));
  });

  it("builds once per process, so hot reloads and repeated imports share it", () => {
    for (const [name, value] of Object.entries(LOCAL)) vi.stubEnv(name, value);
    expect(getRoot()).toBe(getRoot());
  });
});
