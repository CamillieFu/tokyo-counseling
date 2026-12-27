"use client";

import type { AccountsOffer } from "@/core/contracts/account";
import type { Locale } from "@/core/contracts/chat";
import type { AccountText } from "@/i18n/account";
import type { Messages } from "@/i18n/messages";
import type { AccountStatus } from "@/ui/account/account-client";
import { AccountSheet } from "@/ui/account/AccountSheet";
import { SignInSheet } from "@/ui/account/SignInSheet";
import { Sheet } from "@/ui/primitives/Sheet";

export type AccountSheetName = "signIn" | "account" | "deleted";

/** The chat's account sheets: sign in, the account itself, and the line after delete everything. */
export function AccountSheets({
  open,
  accounts,
  account,
  locale,
  text,
  words,
  onOpen,
  onClose,
  onAccount,
  onDeleted,
  onFocusLost,
}: {
  open: AccountSheetName | null;
  accounts: AccountsOffer | null;
  account: AccountStatus;
  locale: Locale;
  text: Messages;
  words: AccountText;
  onOpen: (sheet: AccountSheetName) => void;
  onClose: () => void;
  onAccount: (status: AccountStatus) => void;
  /** Delete everything succeeded: the chat clears this tab's conversation, then shows "deleted". */
  onDeleted: () => void;
  /** The header button that opened the sheet is gone (signed out, deleted): put focus somewhere useful. */
  onFocusLost: () => void;
}) {
  return (
    <>
      {accounts ? (
        <SignInSheet
          open={open === "signIn"}
          methods={accounts.signInMethods}
          text={text}
          words={words}
          onClose={onClose}
        />
      ) : null}
      {account.kind === "signed_in" ? (
        <AccountSheet
          open={open === "account"}
          account={account.account}
          locale={locale}
          text={text}
          words={words}
          onClose={onClose}
          onRenamed={(nickname) =>
            onAccount({ kind: "signed_in", account: { ...account.account, nickname } })
          }
          onSignedOut={() => {
            onAccount({ kind: "signed_out" });
            onClose();
            onFocusLost();
          }}
          onDeleted={onDeleted}
          // Allowed in teen mode too: only an existing account holder gets here, and a fresh sign-in is
          // how an account later marked as a teen's can still be deleted (FR11.1).
          onSignInAgain={() => onOpen("signIn")}
        />
      ) : null}
      <Sheet
        open={open === "deleted"}
        title={words.deleteTitle}
        closeLabel={text.close}
        onClose={() => {
          onClose();
          onFocusLost();
        }}
      >
        {/* Rendered on opening, so the live region has a change to announce. */}
        <p role="status">{open === "deleted" ? words.deleted : ""}</p>
      </Sheet>
    </>
  );
}
