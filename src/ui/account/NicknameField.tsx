"use client";

import { useId } from "react";
import { NICKNAME_MAX } from "@/core/contracts/account";
import type { AccountText } from "@/i18n/account";
import { nicknameAccepted } from "@/ui/account/consent";
import styles from "./account.module.css";

/** The optional nickname (FR11.3), with the server's own rule shown as the hint when it isn't met. */
export function NicknameField({
  value,
  words,
  onChange,
}: {
  value: string;
  words: AccountText;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const ok = nicknameAccepted(value);
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{words.nicknameLabel}</label>
      <input
        id={id}
        className={styles.textInput}
        value={value}
        maxLength={NICKNAME_MAX}
        autoComplete="off"
        aria-invalid={!ok}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={`${id}-hint`} className={styles.hint}>
        {ok ? words.nicknameHint : words.nicknameInvalid}
      </p>
    </div>
  );
}
