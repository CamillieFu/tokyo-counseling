import { describe, expect, it } from "vitest";
import {
  assertSafeForEnvironment,
  ConfigurationError,
  resolveEnvironment,
  type AdapterSelection,
  type RequiredValues,
} from "./environment";

const productionAdapters: AdapterSelection = {
  chatModel: "anthropic",
  classifier: "anthropic",
  keyProvider: "kms",
  localDataKey: false,
  devSignIn: false,
  budgetPreview: false,
  rateLimitStore: "valkey",
  spendLedger: "postgres",
};

const allPresent: RequiredValues = {
  kmsKeyId: true,
  databaseUrl: true,
  redisUrl: true,
  redisTls: true,
  publicOrigin: true,
  killSwitchParameter: true,
};

describe("resolveEnvironment", () => {
  it("returns local only when the value is exactly 'local'", () => {
    expect(resolveEnvironment("local")).toBe("local");
  });

  it.each([undefined, "", "production", "Local", " local", "staging", "dev"])(
    "treats %j as production (fails closed)",
    (value) => {
      expect(resolveEnvironment(value)).toBe("production");
    },
  );
});

describe("assertSafeForEnvironment in production", () => {
  it("accepts production adapters with every required value present", () => {
    expect(() => assertSafeForEnvironment("production", productionAdapters, allPresent)).not.toThrow();
  });

  it.each<[string, Partial<AdapterSelection>]>([
    ["the mock model", { chatModel: "mock" }],
    ["the mock safety classifier", { classifier: "mock" }],
    ["the local key provider", { keyProvider: "local" }],
    ["a LOCAL_DATA_KEY beside KMS", { localDataKey: true }],
    ["the test sign-in", { devSignIn: true }],
    ["the budget preview", { budgetPreview: true }],
    ["in-memory rate limits", { rateLimitStore: "memory", spendLedger: "memory" }],
  ])("refuses to start with %s", (_name, override) => {
    expect(() =>
      assertSafeForEnvironment("production", { ...productionAdapters, ...override }, allPresent),
    ).toThrow(ConfigurationError);
  });

  it.each<[string, Partial<RequiredValues>]>([
    ["KMS_KEY_ID", { kmsKeyId: false }],
    ["DATABASE_URL", { databaseUrl: false }],
    ["PUBLIC_ORIGIN", { publicOrigin: false }],
    ["KILL_SWITCH_PARAMETER", { killSwitchParameter: false }],
    ["REDIS_URL", { redisUrl: false }],
    ["REDIS_URL must use TLS", { redisTls: false }],
  ])("refuses to start without %s", (name, override) => {
    expect(() =>
      assertSafeForEnvironment("production", productionAdapters, { ...allPresent, ...override }),
    ).toThrow(name);
  });

  it("reports every problem at once, so one restart fixes all of them", () => {
    const error = captureError(() =>
      assertSafeForEnvironment(
        "production",
        {
          chatModel: "mock",
          classifier: "mock",
          keyProvider: "local",
          localDataKey: true,
          devSignIn: true,
          budgetPreview: true,
          rateLimitStore: "memory",
          spendLedger: "memory",
        },
        {
          kmsKeyId: false,
          databaseUrl: false,
          redisUrl: false,
          redisTls: false,
          publicOrigin: false,
          killSwitchParameter: false,
        },
      ),
    );
    expect(error).toBeInstanceOf(ConfigurationError);
    expect((error as ConfigurationError).problems).toHaveLength(13);
  });
});

describe("assertSafeForEnvironment locally", () => {
  it("allows every fallback and missing production values", () => {
    expect(() =>
      assertSafeForEnvironment(
        "local",
        {
          chatModel: "mock",
          classifier: "mock",
          keyProvider: "local",
          localDataKey: true,
          devSignIn: true,
          budgetPreview: true,
          rateLimitStore: "memory",
          spendLedger: "memory",
        },
        {
          kmsKeyId: false,
          databaseUrl: false,
          redisUrl: false,
          redisTls: false,
          publicOrigin: false,
          killSwitchParameter: false,
        },
      ),
    ).not.toThrow();
  });
});

function captureError(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}
