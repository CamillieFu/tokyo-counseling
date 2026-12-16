import type { MetricName, MetricTags, Metrics } from "@/ports/metrics";

// One JSON line per count on stdout, which CloudWatch (or a local terminal) collects. Only the metric's
// name and its enum-like tags are written: never content.

export function createStdoutMetrics(
  write: (line: string) => void = (line) => process.stdout.write(line),
): Metrics {
  return {
    count(name: MetricName, tags: MetricTags = {}) {
      // Tags first, so no tag can overwrite the metric's name or time.
      write(`${JSON.stringify({ ...tags, metric: name, at: new Date().toISOString() })}\n`);
    },
  };
}

/** For tests and places that don't report. */
export const NO_METRICS: Metrics = { count: () => {} };
