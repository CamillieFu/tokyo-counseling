"use client";

import { signInPath, type Provider } from "@/core/contracts/account";
import type { AccountText } from "@/i18n/account";
import type { Messages } from "@/i18n/messages";
import { Sheet } from "@/ui/primitives/Sheet";
import chat from "@/ui/chat/chat.module.css";
import styles from "./account.module.css";

/**
 * One button per sign-in method this server offers (FR11.2). Each *replaces* the page rather than
 * adding to history, so after a quick exit Back can't return to Hidamari (FR5.2); the conversation
 * waits in this tab's storage.
 */
export function SignInMethods({ methods, words }: { methods: readonly Provider[]; words: AccountText }) {
  return (
    <ul className={styles.methods}>
      {methods.map((method) => (
        <li key={method}>
          <button
            type="button"
            className={chat.primary}
            onClick={() => window.location.replace(signInPath(method))}
          >
            {words.signInWith[method]}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The sign-in sheet (FR11.1): why to sign in, the methods, and that it's for adults and optional. */
export function SignInSheet({
  open,
  methods,
  text,
  words,
  onClose,
}: {
  open: boolean;
  methods: readonly Provider[];
  text: Messages;
  words: AccountText;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} title={words.signInTitle} closeLabel={text.close} onClose={onClose}>
      <p>{words.signInIntro}</p>
      <SignInMethods methods={methods} words={words} />
      <p className={styles.hint}>{words.signInAdults}</p>
    </Sheet>
  );
}
