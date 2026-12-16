import { describe, expect, it } from "vitest";
import { createStdoutMetrics, NO_METRICS } from "@/adapters/observability/stdout-metrics";

describe("stdout metrics", () => {
  it("writes one JSON line per count with only the name and tags", () => {
    const lines: string[] = [];
    createStdoutMetrics((line) => lines.push(line)).count("classifier_failure", {
      kind: "api_error",
      status: 400,
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.endsWith("\n")).toBe(true);
    const parsed = JSON.parse(lines[0] ?? "") as Record<string, unknown>;
    expect(parsed).toMatchObject({ metric: "classifier_failure", kind: "api_error", status: 400 });
    expect(Object.keys(parsed).sort()).toEqual(["at", "kind", "metric", "status"]);
  });

  it("never lets a tag overwrite the metric's name or time", () => {
    const lines: string[] = [];
    createStdoutMetrics((line) => lines.push(line)).count("reply_refusal", { metric: "spoofed", at: "x" });
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ metric: "reply_refusal" });
    expect(JSON.parse(lines[0] ?? "").at).not.toBe("x");
  });

  it("has a no-op for places that don't report", () => {
    expect(() => NO_METRICS.count("reply_refusal")).not.toThrow();
  });
});
