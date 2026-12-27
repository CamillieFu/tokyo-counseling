import { describe, expect, it } from "vitest";
import type { AccountsRoot } from "@/composition/root";
import { accountsOffer } from "./accounts-offer";

const withAccounts = (devSignIn: boolean) => () => ({ accounts: { devSignIn } as AccountsRoot });

describe("what a page offers for accounts", () => {
  it("offers the test sign-in where it's switched on", () => {
    expect(accountsOffer(withAccounts(true))).toEqual({ signInMethods: ["dev"] });
  });

  it("offers accounts with no sign-in method yet where it isn't (until slice 3's providers)", () => {
    expect(accountsOffer(withAccounts(false))).toEqual({ signInMethods: [] });
  });

  it("offers nothing without a database", () => {
    expect(accountsOffer(() => ({ accounts: null }))).toBeNull();
  });

  it("offers nothing when the root can't start", () => {
    expect(
      accountsOffer(() => {
        throw new Error("missing configuration");
      }),
    ).toBeNull();
  });
});
