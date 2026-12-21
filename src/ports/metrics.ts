// Counters for what must never go unnoticed (05 §8): tags are enum-like values and status codes only,
// never message content, user data or network keys.

export type MetricName =
  | "classifier_failure"
  | "classifier_refusal"
  | "reply_failure"
  | "reply_refusal"
  /** The wrap-up couldn't write a きもちメモ (by kind), or the model declined (by category). */
  | "wrap_up_failure"
  | "wrap_up_refusal"
  /** A request whose network couldn't be identified: in production, the viewer header is missing. */
  | "network_unknown"
  /** A rate-limit check that couldn't reach Valkey and fell back to the in-memory limits. */
  | "rate_limit_store_failure"
  /** A reply opened a code block and was ended there (not a free assistant, A14). */
  | "reply_code_cut"
  /** The kill switch's SSM parameter couldn't be read; the last value stands. */
  | "runtime_flags_read_failed"
  /** The spend slot couldn't be leased, renewed or saved (06 §8); the task runs on a tenth of D. */
  | "spend_ledger_failure"
  /** A sign-in or account action failed (by action); the person saw a calm retry. */
  | "account_failure";

export type MetricTags = Readonly<Record<string, string | number>>;

export interface Metrics {
  count(name: MetricName, tags?: MetricTags): void;
}
