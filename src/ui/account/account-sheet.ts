import type { ErrorCode, Locale } from "@/core/contracts/chat";

// The account sheet's rules (FR11.6, 03 §5), kept out of the component so they're tested directly.

/** The day an unused account would be deleted (D3), as a date in Japan, where the service runs. */
export function keptUntilDay(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "ja" ? "ja-JP" : "en-GB", {
    dateStyle: "long",
    timeZone: "Asia/Tokyo",
  }).format(new Date(iso));
}

/**
 * What a failed change says, and what it leads to. A delete with a stale sign-in asks for a fresh one
 * (so whoever picks up a phone can't wipe the account); a session that has ended is signed out here too.
 */
export function accountFailure(code: ErrorCode | "offline"): {
  message: "recentSignIn" | "sessionEnded" | "offline" | "accountFailed";
  signInAgain: boolean;
  signedOut: boolean;
} {
  if (code === "recent_sign_in_required")
    return { message: "recentSignIn", signInAgain: true, signedOut: false };
  if (code === "signed_out") return { message: "sessionEnded", signInAgain: true, signedOut: true };
  if (code === "offline") return { message: "offline", signInAgain: false, signedOut: false };
  return { message: "accountFailed", signInAgain: false, signedOut: false };
}
