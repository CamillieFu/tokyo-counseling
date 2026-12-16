import { appendFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { linksToCheck, verificationProblems } from "@/core/support/resource";
import { checkLink, mapPerHost, PER_HOST_CONCURRENCY } from "./check";

// `pnpm support:check`: every entry's verification date, then every link opened for real (06 §11).
// Exits 1 on a stale date or a hard link failure; soft failures (site unreachable) only warn.

const today = new Date().toISOString().slice(0, 10);
const failures = verificationProblems(SUPPORT_RESOURCES, today);
const warnings: string[] = [];

const links = linksToCheck(SUPPORT_RESOURCES);
const results = await mapPerHost(links, PER_HOST_CONCURRENCY, async ({ id, link }) => {
  try {
    return { id, url: link.url, result: await checkLink(link, { fetch, sleep }) };
  } catch (error) {
    // checkLink returns failures as values, so this is a bug in the checker: fail loudly, keep the rest.
    const reason = `the check itself crashed: ${error instanceof Error ? error.message : String(error)}`;
    return { id, url: link.url, result: { ok: false, severity: "hard", reason } as const };
  }
});

for (const { id, url, result } of results) {
  if (result.ok) {
    console.log(`ok    ${id}  ${url}`);
  } else if (result.severity === "hard") {
    console.log(`FAIL  ${id}  ${url}  (${result.reason})`);
    failures.push(`${id}: ${url}: ${result.reason}`);
  } else {
    console.log(`WARN  ${id}  ${url}  (${result.reason})`);
    warnings.push(`${id}: ${url}: ${result.reason}`);
  }
}

const report = [
  failures.length > 0 ? `### Support contacts need attention\n\n- ${failures.join("\n- ")}` : "",
  warnings.length > 0 ? `### Couldn't reach (not failing)\n\n- ${warnings.join("\n- ")}` : "",
]
  .filter(Boolean)
  .join("\n\n");

// In GitHub Actions the report goes to the run summary; the workflow turns failures, and on the weekly
// run also unreachable sites, into an issue, so a site that blocks the runner can't go unchecked unseen.
if (process.env.GITHUB_STEP_SUMMARY && report) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
if (process.env.SUPPORT_REPORT_FILE && report) appendFileSync(process.env.SUPPORT_REPORT_FILE, `${report}\n`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `unreachable=${warnings.length}\n`);

if (failures.length > 0) {
  console.error(`\n${failures.length} problem(s) with support contacts:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(
  `\n${links.length - warnings.length} of ${links.length} links verified` +
    (warnings.length > 0 ? `; ${warnings.length} unreachable (warning only)` : "") +
    "; every entry verified within 6 months.",
);
