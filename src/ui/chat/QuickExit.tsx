"use client";

import { useEffect } from "react";
import { isImeKeyEvent } from "@/ui/chat/keyboard";
import { quickExit } from "@/ui/chat/quick-exit";
import styles from "./chat.module.css";

/**
 * The quick exit (FR5.2) on every screen: an × button (named for screen readers, explained in the
 * welcome notice), and Esc when no sheet is open
 * (an open sheet takes Esc to close itself) and no IME conversion is being cancelled. The chat passes
 * `onExit` to stop its reply and saving first; elsewhere it just leaves.
 */
export function QuickExit({
  label,
  help,
  onExit = quickExit,
}: {
  label: string;
  help: string;
  onExit?: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeKeyEvent(event) && !document.querySelector("dialog[open]"))
        onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);

  return (
    <button type="button" className={styles.exit} onClick={() => onExit()} aria-label={label} title={help}>
      <span aria-hidden="true">×</span>
    </button>
  );
}
