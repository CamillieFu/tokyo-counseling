"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "./Sheet.module.css";

/**
 * A sheet that slides over the screen (05 §9), built on the native modal <dialog>: the browser traps
 * focus inside it, makes the page behind inert, closes it on Esc and returns focus afterwards (NFR-U2).
 */
export function Sheet({
  open,
  title,
  closeLabel,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId(); // one per sheet, so each dialog is announced by its own title
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // The dialog's `close` event also fires, a moment later, when the screen has already closed it (by
  // switching to another sheet); reporting that would close the sheet that just opened.
  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={titleId}
      onClose={() => {
        if (openRef.current) onClose();
      }}
    >
      <div className={styles.header}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <button type="button" className={styles.close} onClick={onClose}>
          {closeLabel}
        </button>
      </div>
      {/* Focusable, so a keyboard can scroll a long sheet even when it holds no buttons or links
          (WCAG 2.1.1; found by axe in Safari on Linux, where the text runs taller). */}
      <div className={styles.body} tabIndex={0}>
        {children}
      </div>
    </dialog>
  );
}
