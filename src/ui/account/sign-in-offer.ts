import type { AccountsOffer } from "@/core/contracts/account";
import type { ConversationMode } from "@/core/contracts/chat";
import type { AccountStatus } from "@/ui/account/account-client";

/**
 * Whether the chat offers sign-in (FR11.1, FR13): to someone known to be signed out, where a sign-in
 * method exists, and never in teen mode, since accounts are 18+. Nor on the "support is still here"
 * screen after a crisis, where the contacts are the only thing to show.
 */
export function offersSignIn(input: {
  accounts: AccountsOffer | null;
  account: AccountStatus;
  mode: ConversationMode;
  supportOnly: boolean;
}): boolean {
  return (
    input.accounts !== null &&
    input.accounts.signInMethods.length > 0 &&
    input.account.kind === "signed_out" &&
    input.mode !== "teen" &&
    !input.supportOnly
  );
}
