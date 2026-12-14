#!/usr/bin/env node
// Writes .env.local with random local keys, once. Existing values are never overwritten, so a
// restart or a second run can't invalidate reply signatures or encrypted notes (06 §10, C12).
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const STATIC_DEFAULTS = {
  HIDAMARI_ENV: "local",
  DATABASE_URL: "postgres://hidamari:local-only@127.0.0.1:5432/hidamari",
  REDIS_URL: "redis://127.0.0.1:6379",
  HIDAMARI_DEV_LOGIN: "1",
};

const GENERATED_KEYS = ["LOCAL_DATA_KEY", "SUBJECT_HASH_KEY", "RATE_LIMIT_HASH_KEY"];

/** Parses `KEY=value` lines; blank values count as missing. */
export function parseEnv(text) {
  const values = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && match[2] !== "") values.set(match[1], match[2]);
  }
  return values;
}

/** Returns the lines to append so every variable has a value, without touching existing ones. */
export function missingLines(existingText, random = (n) => randomBytes(n)) {
  const existing = parseEnv(existingText);
  const lines = [];
  for (const [key, value] of Object.entries(STATIC_DEFAULTS)) {
    if (!existing.has(key)) lines.push(`${key}=${value}`);
  }
  for (const key of GENERATED_KEYS) {
    if (!existing.has(key)) lines.push(`${key}=${random(32).toString("base64")}`);
  }
  if (!existing.has("TOKEN_SIGNING_KEYS")) {
    lines.push(`TOKEN_SIGNING_KEYS=k1:${random(32).toString("base64")}`);
  }
  return lines;
}

function main() {
  const path = new URL("../.env.local", import.meta.url);
  const existing = existsSync(path) ? readFileSync(path, "utf8") : "";
  const lines = missingLines(existing);
  if (lines.length === 0) {
    console.log(".env.local is already complete; nothing changed.");
    return;
  }
  const separator = existing === "" || existing.endsWith("\n") ? "" : "\n";
  writeFileSync(path, `${existing}${separator}${lines.join("\n")}\n`, { mode: 0o600 });
  const names = lines.map((line) => line.split("=")[0]).join(", ");
  console.log(`.env.local: added ${names}. Keep this file private; it is gitignored.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
