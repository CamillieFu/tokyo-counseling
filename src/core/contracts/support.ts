import type { Locale } from "@/core/contracts/chat";

// What the browser needs to show a verified support contact (FR5): built on the server from the
// hand-verified list and bundled into the page, so phone numbers only ever come from that list.

export type Localized = Readonly<Record<Locale, string>>;

export interface SupportContact {
  id: string;
  /** Display order is already decided by the server; the tier only lets the screen group or label. */
  tier: "emergency" | "24h" | "limited";
  name: Localized;
  hours: Localized;
  note?: Localized;
  /** ISO 639-1 codes; the screen marks Japanese-only lines for English readers. */
  languages: readonly string[];
  channel: "phone" | "chat" | "web";
  /** For phone contacts: digits and hyphens, or a short dial code such as #8008. */
  phone?: string;
  /** For chat and web contacts: the verified https link. */
  url?: string;
}

/** A `tel:` link that dials exactly the listed number: hyphens removed, `#` encoded. */
export function telHref(phone: string): string {
  return `tel:${encodeURIComponent(phone.replace(/-/g, ""))}`;
}
