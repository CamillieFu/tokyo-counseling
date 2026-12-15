import { setTimeout as sleep } from "node:timers/promises";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { linksToCheck, staleResources } from "@/core/support/resource";
import { checkLink } from "./check";

// `pnpm support:check`: freshness of every entry, then every link opened for real (06 §11).
// Run in CI on changes to the list and weekly; exits non-zero on any failure.

const today = new Date().toISOString().slice(0, 10);
const problems: string[] = [];

for (const id of staleResources(SUPPORT_RESOURCES, today)) {
  problems.push(`${id}: last verified more than 6 months ago; re-check it against its source page`);
}

const links = linksToCheck(SUPPORT_RESOURCES);
const results = await Promise.all(
  links.map(async ({ id, link }) => ({ id, url: link.url, result: await checkLink(link, { fetch, sleep }) })),
);

for (const { id, url, result } of results) {
  if (result.ok) {
    console.log(`ok    ${id}  ${url}`);
  } else {
    console.log(`FAIL  ${id}  ${url}  (${result.reason})`);
    problems.push(`${id}: ${url}: ${result.reason}`);
  }
}

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s) with support contacts:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`\nAll ${links.length} links open the right page; every entry verified within 6 months.`);
