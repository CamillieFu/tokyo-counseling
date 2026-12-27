import { describe, expect, it } from "vitest";
import { offersSignIn } from "@/ui/account/sign-in-offer";

const offered = {
  accounts: { signInMethods: ["dev" as const] },
  account: { kind: "signed_out" as const },
  mode: "anonymous" as const,
  supportOnly: false,
};

describe("offering sign-in (FR11.1)", () => {
  it("offers it to a signed-out adult where a sign-in method exists", () => {
    expect(offersSignIn(offered)).toBe(true);
  });

  it("never offers it in teen mode: accounts are 18+ (FR13)", () => {
    expect(offersSignIn({ ...offered, mode: "teen" })).toBe(false);
  });

  it.each([
    ["there are no accounts here", { accounts: null }],
    ["no sign-in method exists yet", { accounts: { signInMethods: [] } }],
    ["the person is already signed in", { account: { kind: "signed_in" as const, account: {} as never } }],
    ["the account check failed", { account: { kind: "unknown" as const } }],
    ["only the contacts are showing after a crisis", { supportOnly: true }],
  ])("doesn't offer it when %s", (_name, change) => {
    expect(offersSignIn({ ...offered, ...change })).toBe(false);
  });
});
