#!/usr/bin/env node
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_INTERVAL_MONTHS = 6;
export const WARN_DAYS_BEFORE_DUE = 30;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const REQUIRED_FIELDS = ["title", "last_reviewed", "review_interval_months", "reviewed_by"];

export function parseFrontMatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    fields[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return fields;
}

export function parseDate(value) {
  if (!DATE_PATTERN.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Rejects dates like 2026-02-30, which Date.UTC silently rolls over.
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

// Clamps to the month's last day, so Aug 31 + 6 months is Feb 28/29, not Mar 3.
export function addMonths(date, months) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDayOfTargetMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDayOfTargetMonth)));
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  return Math.round((to - from) / 86_400_000);
}

function hasAuditLogRow(content, isoDate) {
  const auditLog = content.split(/^## Audit log\s*$/m)[1];
  if (!auditLog) return false;
  return auditLog.split(/\r?\n/).some((line) => line.trim().startsWith(`| ${isoDate} |`));
}

/** Checks one legal document's review status as of `today` (a UTC midnight Date). */
export function checkLegalDocument(content, today) {
  const errors = [];
  const warnings = [];
  const fields = parseFrontMatter(content);

  if (!fields) {
    return { errors: ["missing front matter (--- ... ---) at the top of the file"], warnings, dueDate: null };
  }
  for (const field of REQUIRED_FIELDS) {
    if (!fields[field]) errors.push(`missing front matter field "${field}"`);
  }
  if (errors.length > 0) return { errors, warnings, dueDate: null };

  const lastReviewed = parseDate(fields.last_reviewed);
  if (!lastReviewed) {
    errors.push(`last_reviewed "${fields.last_reviewed}" is not a valid YYYY-MM-DD date`);
  } else if (lastReviewed > today) {
    errors.push(`last_reviewed ${fields.last_reviewed} is in the future`);
  }

  const interval = Number(fields.review_interval_months);
  if (!Number.isInteger(interval) || interval < 1 || interval > MAX_INTERVAL_MONTHS) {
    errors.push(
      `review_interval_months must be a whole number from 1 to ${MAX_INTERVAL_MONTHS} (got "${fields.review_interval_months}")`,
    );
  }

  if (lastReviewed && !hasAuditLogRow(content, fields.last_reviewed)) {
    errors.push(`no row dated ${fields.last_reviewed} under "## Audit log"; add one describing this review`);
  }

  if (errors.length > 0 || !lastReviewed) return { errors, warnings, dueDate: null };

  const dueDate = addMonths(lastReviewed, interval);
  const daysLeft = daysBetween(today, dueDate);
  if (daysLeft < 0) {
    errors.push(`review overdue since ${formatDate(dueDate)} (last reviewed ${fields.last_reviewed})`);
  } else if (daysLeft <= WARN_DAYS_BEFORE_DUE) {
    warnings.push(`review due ${formatDate(dueDate)} (in ${daysLeft} days)`);
  }
  return { errors, warnings, dueDate };
}

export function todayUtc(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

async function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const legalDir = path.join(repoRoot, "docs/legal");
  const files = (await readdir(legalDir)).filter((name) => name.endsWith(".md")).sort();

  if (files.length === 0) {
    console.error(`::error::No legal documents found in docs/legal`);
    process.exit(1);
  }

  const today = todayUtc();
  let failed = false;
  for (const name of files) {
    const relativePath = `docs/legal/${name}`;
    const { errors, warnings, dueDate } = checkLegalDocument(
      await readFile(path.join(legalDir, name), "utf8"),
      today,
    );
    for (const message of warnings) console.log(`::warning file=${relativePath}::${message}`);
    for (const message of errors) console.log(`::error file=${relativePath}::${message}`);
    if (errors.length > 0) failed = true;
    else console.log(`ok  ${relativePath} (next review due ${formatDate(dueDate)})`);
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
