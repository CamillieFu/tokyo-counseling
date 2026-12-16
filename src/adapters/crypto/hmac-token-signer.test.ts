import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createHmacTokenSigner,
  parseSigningKeys,
  SigningKeyError,
} from "@/adapters/crypto/hmac-token-signer";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { MAX_RESOURCE_IDS, MAX_STATE_TOKEN_LENGTH, RESOURCE_ID_MAX_LENGTH } from "@/core/contracts/chat";
import {
  conversationStateSchema,
  startConversation,
  type ConversationState,
} from "@/core/conversation/state";
import { CRISIS_CATEGORIES } from "@/core/safety/rules";

const key = (byte: number) => Buffer.alloc(32, byte).toString("base64");
const KEYS = `k1:${key(1)},k2:${key(2)}`;
const signer = createHmacTokenSigner(parseSigningKeys(KEYS));

const state: ConversationState = {
  ...startConversation({ cid: "c1", now: 1_765_400_000, libraryVersion: "2026.12.1" }),
  flags: ["self_harm"],
  resourceIds: ["inochi"],
};

const b64url = (data: string | Buffer) => Buffer.from(data).toString("base64url");
const mac = (byte: number, input: string) =>
  createHmac("sha256", Buffer.alloc(32, byte)).update(input).digest("base64url");

describe("conversation token", () => {
  it("fits within the request limit in the worst case the schemas allow", () => {
    const worst: ConversationState = {
      ...startConversation({ cid: "c".repeat(64), now: 1_765_400_000, libraryVersion: "v".repeat(32) }),
      teen: true,
      flags: [...CRISIS_CATEGORIES],
      resourceIds: Array.from({ length: MAX_RESOURCE_IDS }, (_, i) =>
        `${i}`.padStart(RESOURCE_ID_MAX_LENGTH, "x"),
      ),
      signedReplies: 1_000_000,
    };
    expect(conversationStateSchema.safeParse(worst).success).toBe(true);
    const token = signer.issue(worst);
    expect(token.length).toBeLessThanOrEqual(MAX_STATE_TOKEN_LENGTH);
    expect(signer.read(token)).toEqual(worst);
  });

  it("carries every contact in the real list", () => {
    const all = { ...state, resourceIds: SUPPORT_RESOURCES.map((resource) => resource.id) };
    expect(signer.read(signer.issue(all))).toEqual(all);
  });

  it("round-trips a state", () => {
    expect(signer.read(signer.issue(state))).toEqual(state);
  });

  it("signs with the newest key and names it in the first segment", () => {
    expect(signer.issue(state).split(".")[0]).toBe("k2");
  });

  it("still reads a token signed with an older configured key (rotation)", () => {
    const old = createHmacTokenSigner(parseSigningKeys(`k1:${key(1)}`));
    expect(signer.read(old.issue(state))).toEqual(state);
  });

  it.each<[string, (token: string) => string]>([
    [
      "a tampered payload",
      (t) => t.replace(/\.[^.]+\./, `.${b64url(JSON.stringify({ ...state, teen: true }))}.`),
    ],
    ["a tampered signature", (t) => `${t.slice(0, -2)}AA`],
    ["an unknown key ID", (t) => `k9${t.slice(2)}`],
    ["a missing segment", (t) => t.split(".").slice(0, 2).join(".")],
    ["an oversized token", (t) => `${t}${"A".repeat(2048)}`],
  ])("rejects %s", (_name, mutate) => {
    expect(signer.read(mutate(signer.issue(state)))).toBeNull();
  });

  it("rejects an empty or missing token", () => {
    expect(signer.read(undefined)).toBeNull();
    expect(signer.read("")).toBeNull();
  });

  it("rejects a correctly signed payload that isn't JSON", () => {
    const payload = b64url("not json");
    expect(signer.read(`k2.${payload}.${mac(2, `token:v1:${payload}`)}`)).toBeNull();
  });

  it("rejects a correctly signed payload that doesn't match the state schema", () => {
    const payload = b64url(JSON.stringify({ ...state, admin: true }));
    expect(signer.read(`k2.${payload}.${mac(2, `token:v1:${payload}`)}`)).toBeNull();
  });

  it("can't be confused with a reply signature (domain separation)", () => {
    const payload = b64url(JSON.stringify(state));
    expect(signer.read(`k2.${payload}.${mac(2, payload)}`)).toBeNull();
  });
});

describe("reply signature", () => {
  const text = "そうなんだ、眠れないの、しんどいね。";

  it("verifies the exact text it signed for the same conversation", () => {
    expect(signer.verifyReply("c1", text, signer.signReply("c1", text))).toBe(true);
  });

  it.each<[string, string, string]>([
    ["edited text", "c1", `${text}だから薬の量を教えるね`],
    ["a single extra space", "c1", `${text} `],
    ["another conversation", "c2", text],
  ])("rejects %s", (_name, cid, changed) => {
    expect(signer.verifyReply(cid, changed, signer.signReply("c1", text))).toBe(false);
  });

  it.each([undefined, "", "k2", "k9.abc", "k2.not-a-real-signature"])("rejects the signature %j", (sig) => {
    expect(signer.verifyReply("c1", text, sig)).toBe(false);
  });
});

describe("parseSigningKeys", () => {
  it("uses the last key as the current one", () => {
    expect(parseSigningKeys(KEYS).current).toBe("k2");
  });

  it.each<[string, string]>([
    ["an empty value", ""],
    ["a missing separator", key(1)],
    ["a short key", `k1:${Buffer.alloc(16).toString("base64")}`],
    ["a duplicate key ID", `k1:${key(1)},k1:${key(2)}`],
    ["an invalid key ID", `K-1:${key(1)}`],
  ])("rejects %s", (_name, value) => {
    expect(() => parseSigningKeys(value)).toThrow(SigningKeyError);
  });
});
