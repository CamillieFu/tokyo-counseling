"use client";

import { signInPath, type Provider } from "@/core/contracts/account";
import type { AccountText } from "@/i18n/account";
import type { Messages } from "@/i18n/messages";
import { Sheet } from "@/ui/primitives/Sheet";
import chat from "@/ui/chat/chat.module.css";
import styles from "./account.module.css";

/**
 * The sign-in sheet (FR11.1, FR11.2): one button per method this server offers. Each is a plain link,
 * because signing in leaves for the provider; the conversation waits in this tab's storage.
 */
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
      <ul className={styles.methods}>
        {methods.map((method) => (
          <li key={method}>
            <a className={chat.primary} href={signInPath(method)}>
              {words.signInWith[method]}
            </a>
          </li>
        ))}
      </ul>
      <p className={styles.hint}>{words.signInAdults}</p>
    </Sheet>
  );
}
