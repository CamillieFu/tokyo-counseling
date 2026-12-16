import { describe, expect, it } from "vitest";
import { telHref } from "@/core/contracts/support";

describe("telHref", () => {
  it.each([
    ["0120-061-338", "tel:0120061338"],
    ["119", "tel:119"],
    ["#8008", "tel:%238008"],
  ])("%s → %s", (phone, href) => {
    expect(telHref(phone)).toBe(href);
  });
});
