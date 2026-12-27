import { describe, expect, it } from "vitest";
import { accountFailure, keptUntilDay } from "@/ui/account/account-sheet";

describe("the account sheet", () => {
  it("shows the deletion day as a date in Japan, in the screen's language (D3)", () => {
    // 20:00 UTC on the 25th is already the 26th in Tokyo.
    expect(keptUntilDay("2027-12-25T20:00:00.000Z", "ja")).toBe("2027年12月26日");
    expect(keptUntilDay("2027-12-25T20:00:00.000Z", "en")).toBe("26 December 2027");
  });

  it("asks for a fresh sign-in when deleting with an old one, without signing out", () => {
    expect(accountFailure("recent_sign_in_required")).toEqual({
      message: "recentSignIn",
      signInAgain: true,
      signedOut: false,
    });
  });

  it("treats an ended session as signed out, with a way to sign in again", () => {
    expect(accountFailure("signed_out")).toEqual({
      message: "sessionEnded",
      signInAgain: true,
      signedOut: true,
    });
  });

  it.each([
    ["offline", "offline"],
    ["internal", "accountFailed"],
    ["too_long", "accountFailed"],
  ] as const)("keeps the account as it was when %s, with a calm line", (code, message) => {
    expect(accountFailure(code)).toEqual({ message, signInAgain: false, signedOut: false });
  });
});
