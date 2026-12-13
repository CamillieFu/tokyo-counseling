import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addMonths, checkLegalDocument, parseDate, todayUtc } from "./check.mjs";

function legalDocument({
  lastReviewed = "2026-12-10",
  interval = "6",
  reviewedBy = "Owner",
  auditDate = lastReviewed,
  frontMatter = true,
} = {}) {
  const header = frontMatter
    ? `---\ntitle: Legal review\nlast_reviewed: ${lastReviewed}\nreview_interval_months: ${interval}\nreviewed_by: ${reviewedBy}\n---\n`
    : "";
  return `${header}\n# Legal review\n\n## Audit log\n\n| Date | Reviewer | Scope | Result |\n|---|---|---|---|\n| ${auditDate} | Owner | All | Passed |\n`;
}

const day = (iso) => parseDate(iso);

describe("checkLegalDocument", () => {
  it("passes when the review is recent and the audit log matches", () => {
    const result = checkLegalDocument(legalDocument(), day("2026-12-11"));
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
  });

  it("fails once the review interval has passed", () => {
    const result = checkLegalDocument(legalDocument(), day("2027-06-11"));
    assert.match(result.errors.join(), /overdue since 2027-06-10/);
  });

  it("still passes on the due date itself", () => {
    const result = checkLegalDocument(legalDocument(), day("2027-06-10"));
    assert.deepEqual(result.errors, []);
  });

  it("warns within 30 days of the due date", () => {
    const result = checkLegalDocument(legalDocument(), day("2027-05-20"));
    assert.deepEqual(result.errors, []);
    assert.match(result.warnings.join(), /due 2027-06-10 \(in 21 days\)/);
  });

  it("fails when the front matter is missing", () => {
    const result = checkLegalDocument(legalDocument({ frontMatter: false }), day("2026-12-11"));
    assert.match(result.errors.join(), /missing front matter/);
  });

  it("fails when a required field is empty", () => {
    const result = checkLegalDocument(legalDocument({ reviewedBy: "" }), day("2026-12-11"));
    assert.match(result.errors.join(), /reviewed_by/);
  });

  it("fails on an invalid date", () => {
    const result = checkLegalDocument(legalDocument({ lastReviewed: "2026-02-30" }), day("2026-12-11"));
    assert.match(result.errors.join(), /not a valid YYYY-MM-DD date/);
  });

  it("fails when last_reviewed is in the future", () => {
    const result = checkLegalDocument(legalDocument({ lastReviewed: "2027-01-01" }), day("2026-12-11"));
    assert.match(result.errors.join(), /in the future/);
  });

  it("fails when the interval is longer than 6 months", () => {
    const result = checkLegalDocument(legalDocument({ interval: "12" }), day("2026-12-11"));
    assert.match(result.errors.join(), /review_interval_months/);
  });

  it("fails when the interval is not a whole number", () => {
    const result = checkLegalDocument(legalDocument({ interval: "6.5" }), day("2026-12-11"));
    assert.match(result.errors.join(), /review_interval_months/);
  });

  it("fails when no audit log row matches last_reviewed", () => {
    const result = checkLegalDocument(legalDocument({ auditDate: "2026-06-01" }), day("2026-12-11"));
    assert.match(result.errors.join(), /no row dated 2026-12-10/);
  });
});

describe("addMonths", () => {
  it("clamps to the last day of a shorter month", () => {
    assert.equal(addMonths(day("2026-08-31"), 6).toISOString().slice(0, 10), "2027-02-28");
  });

  it("handles leap years", () => {
    assert.equal(addMonths(day("2027-08-31"), 6).toISOString().slice(0, 10), "2028-02-29");
  });

  it("crosses the year boundary", () => {
    assert.equal(addMonths(day("2026-12-10"), 6).toISOString().slice(0, 10), "2027-06-10");
  });
});

describe("todayUtc", () => {
  it("drops the time of day", () => {
    assert.equal(todayUtc(new Date("2026-12-10T23:59:59Z")).toISOString(), "2026-12-10T00:00:00.000Z");
  });
});
