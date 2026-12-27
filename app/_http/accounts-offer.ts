import type { AccountsOffer } from "@/core/contracts/account";
import { getRoot, type Root } from "@/composition/root";

/**
 * Which sign-in methods this server offers, or null without accounts (no database), so a page never
 * asks about an account that can't exist. A root that can't start reads as no accounts. Real providers
 * join the test sign-in in slice 3.
 */
export function accountsOffer(root: () => Pick<Root, "accounts"> = getRoot): AccountsOffer | null {
  try {
    const accounts = root().accounts;
    if (!accounts) return null;
    return { signInMethods: accounts.devSignIn ? ["dev"] : [] };
  } catch {
    return null;
  }
}
