import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { MAX_STATE_TOKEN_LENGTH } from "@/core/contracts/chat";
import { conversationStateSchema, type ConversationState } from "@/core/conversation/state";
import type { TokenSigner } from "@/ports/token-signer";

const MIN_KEY_BYTES = 32;
const KEY_ID = /^[a-z0-9]{1,16}$/;
// Distinct prefixes so a token MAC can never be replayed as a reply signature, or the reverse.
const TOKEN_DOMAIN = "token:v1:";
const REPLY_DOMAIN = "reply:v1:";

export class SigningKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SigningKeyError";
  }
}

export interface SigningKeys {
  keys: ReadonlyMap<string, Buffer>;
  /** The key ID used for new signatures: the last one listed. */
  current: string;
}

/** Parses TOKEN_SIGNING_KEYS (`kid:base64,kid:base64`, newest last). Keys must be at least 32 bytes. */
export function parseSigningKeys(value: string): SigningKeys {
  const keys = new Map<string, Buffer>();
  let current = "";
  for (const entry of value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)) {
    const separator = entry.indexOf(":");
    if (separator === -1) throw new SigningKeyError("each signing key must be written as kid:base64");
    const kid = entry.slice(0, separator);
    const secret = Buffer.from(entry.slice(separator + 1), "base64");
    if (!KEY_ID.test(kid)) throw new SigningKeyError(`invalid signing key ID ${JSON.stringify(kid)}`);
    if (keys.has(kid)) throw new SigningKeyError(`duplicate signing key ID ${kid}`);
    if (secret.length < MIN_KEY_BYTES)
      throw new SigningKeyError(`signing key ${kid} is shorter than 32 bytes`);
    keys.set(kid, secret);
    current = kid;
  }
  if (keys.size === 0) throw new SigningKeyError("no signing keys configured");
  return { keys, current };
}

const mac = (key: Buffer, input: string): Buffer => createHmac("sha256", key).update(input).digest();

function sameMac(expected: Buffer, givenBase64Url: string): boolean {
  const given = Buffer.from(givenBase64Url, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** HMAC-SHA256 token and reply signing (06 §3). Tokens are `kid.payload.mac`, all base64url. */
export function createHmacTokenSigner({ keys, current }: SigningKeys): TokenSigner {
  const currentKey = keys.get(current);
  if (currentKey === undefined) throw new SigningKeyError(`current signing key ${current} is missing`);

  const replyInput = (cid: string, text: string) =>
    `${REPLY_DOMAIN}${cid}:${createHash("sha256").update(text, "utf8").digest("hex")}`;

  return {
    issue(state: ConversationState): string {
      const payload = Buffer.from(JSON.stringify(state), "utf8").toString("base64url");
      return `${current}.${payload}.${mac(currentKey, TOKEN_DOMAIN + payload).toString("base64url")}`;
    },

    read(token: string | undefined): ConversationState | null {
      if (token === undefined || token.length === 0 || token.length > MAX_STATE_TOKEN_LENGTH) return null;
      const [kid, payload, signature, ...rest] = token.split(".");
      if (kid === undefined || payload === undefined || signature === undefined || rest.length > 0)
        return null;
      const key = keys.get(kid);
      if (key === undefined || !sameMac(mac(key, TOKEN_DOMAIN + payload), signature)) return null;
      try {
        const parsed = conversationStateSchema.safeParse(
          JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
        );
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },

    signReply(cid: string, text: string): string {
      return `${current}.${mac(currentKey, replyInput(cid, text)).toString("base64url")}`;
    },

    verifyReply(cid: string, text: string, signature: string | undefined): boolean {
      if (signature === undefined) return false;
      const [kid, value, ...rest] = signature.split(".");
      if (kid === undefined || value === undefined || rest.length > 0) return false;
      const key = keys.get(kid);
      return key !== undefined && sameMac(mac(key, replyInput(cid, text)), value);
    },
  };
}
