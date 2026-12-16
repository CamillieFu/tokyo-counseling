"use client";

import type { FormEvent, KeyboardEvent, Ref } from "react";
import { isImeKeyEvent } from "@/ui/chat/keyboard";
import type { Messages } from "@/i18n/messages";
import styles from "./chat.module.css";

/**
 * The message box (FR1, NFR-U1). Enter sends, Shift+Enter is a new line, and Enter while a Japanese
 * IME is still converting never sends. Empty messages and double-sends are blocked.
 */
export function Composer({
  draft,
  busy,
  text,
  onDraft,
  onSend,
  ref,
}: {
  draft: string;
  busy: boolean;
  text: Messages;
  onDraft: (value: string) => void;
  onSend: (value: string) => void;
  /** The text box, so the screen can return focus to it (after start over). */
  ref?: Ref<HTMLTextAreaElement>;
}) {
  const canSend = !busy && draft.trim() !== "";

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    onSend(draft.trim());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !isImeKeyEvent(event.nativeEvent)) submit(event);
  };

  return (
    <form className={styles.composer} onSubmit={submit}>
      <textarea
        ref={ref}
        className={styles.input}
        value={draft}
        rows={1}
        placeholder={text.placeholder}
        aria-label={text.placeholder}
        enterKeyHint="send"
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <button type="submit" className={styles.send} disabled={!canSend}>
        {text.send}
      </button>
    </form>
  );
}
