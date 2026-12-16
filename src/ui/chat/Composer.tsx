"use client";

import { useRef, type FormEvent, type KeyboardEvent } from "react";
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
}: {
  draft: string;
  busy: boolean;
  text: Messages;
  onDraft: (value: string) => void;
  onSend: (value: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const canSend = !busy && draft.trim() !== "";

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    onSend(draft.trim());
    field.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // keyCode 229 covers Safari, which ends composition before keydown but still reports it this way.
    const composing = event.nativeEvent.isComposing || event.keyCode === 229;
    if (event.key === "Enter" && !event.shiftKey && !composing) submit(event);
  };

  return (
    <form className={styles.composer} onSubmit={submit}>
      <textarea
        ref={field}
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
