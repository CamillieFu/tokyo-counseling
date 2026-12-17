import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LANDING } from "@/i18n/landing";
import { CASES } from "./safety-review/cases";

// The landing page's numbers, checked against the repository, so the page can't drift into claims that
// are no longer true. (Unit tests are shown as a lower bound, "780+", which only goes stale if tests go.)

const ROOT = join(import.meta.dirname, "..");
const stat = (label: string) => LANDING.en.built.stats.find((s) => s.label === label)?.value;

/** Jobs in a GitHub Actions workflow: the keys indented one level under `jobs:`. */
function jobsIn(workflow: string): number {
  const afterJobs = workflow.split(/^jobs:\s*$/m)[1] ?? "";
  const block = afterJobs.split(/^\S/m)[0] ?? "";
  return block.match(/^ {2}[\w-]+:/gm)?.length ?? 0;
}

describe("the landing page's numbers", () => {
  it("counts the safety review's conversations", () => {
    expect(stat("safety review conversations")).toBe(CASES.length);
  });

  it("counts the Terraform modules", () => {
    const modules = readdirSync(join(ROOT, "infra/terraform/modules"), { withFileTypes: true });
    expect(stat("Terraform modules")).toBe(modules.filter((entry) => entry.isDirectory()).length);
  });

  it("counts the CI jobs across every workflow", () => {
    const dir = join(ROOT, ".github/workflows");
    const jobs = readdirSync(dir)
      .filter((name) => name.endsWith(".yml"))
      .reduce((total, name) => total + jobsIn(readFileSync(join(dir, name), "utf8")), 0);
    expect(stat("CI jobs")).toBe(jobs);
  });

  it("counts the e2e runs: every test, on both phones", () => {
    const dir = join(ROOT, "tests/e2e");
    const tests = readdirSync(dir)
      .filter((name) => name.endsWith(".spec.ts"))
      .reduce(
        (total, name) => total + (readFileSync(join(dir, name), "utf8").match(/^\s*test\(/gm)?.length ?? 0),
        0,
      );
    const projects = readFileSync(join(ROOT, "playwright.config.ts"), "utf8").match(/\{ name: "/g)?.length;
    expect(stat("real-browser e2e runs")).toBe(tests * (projects ?? 0));
  });
});
