"use client";

import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/core/contracts/chat";
import type { Messages } from "@/i18n/messages";
import { Sheet } from "@/ui/primitives/Sheet";
import type { Conversation } from "@/ui/chat/conversation";
import { canWrapUp, memoScreen, requestWrapUp, type WrapUpOutcome } from "@/ui/chat/wrap-up";
import styles from "./chat.module.css";

type Phase = { kind: "closed" } | { kind: "loading" } | WrapUpOutcome;

/** What the failure says: the code's own words where they help, otherwise a calm "try again later". */
function failureText(code: Extract<WrapUpOutcome, { kind: "failed" }>["code"], text: Messages): string {
  if (code === "offline") return text.offline;
  if (code === "rate_limited" || code === "resting") return text.errors[code];
  return text.wrapUpFailed;
}

/**
 * 「今日はここまで」 (FR13.6): in teen mode, a button that asks for the きもちメモ and shows it in a
 * sheet. For a flagged teen a fixed line points to help first, and the memo is treated as private
 * (FR13.11, FR5.2). The memo is never stored, not even in this tab's saved session.
 */
export function WrapUp({
  conversation,
  locale,
  text,
  onTalkToSomeone,
}: {
  conversation: Conversation;
  locale: Locale;
  text: Messages;
  /** Opens the support contacts; the memo sheet closes first. */
  onTalkToSomeone: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "closed" });
  const [copied, setCopied] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const close = () => {
    request.current?.abort();
    setPhase({ kind: "closed" });
    setCopied(false);
  };
  const open = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setCopied(false);
    setPhase({ kind: "loading" });
    const outcome = await requestWrapUp({ conversation, locale, signal: controller.signal });
    if (!controller.signal.aborted) setPhase(outcome);
  };
  const copy = async (memo: string) => {
    try {
      await navigator.clipboard.writeText(memo);
      setCopied(true);
    } catch {
      // Copying can be blocked; the memo is still on screen to select.
    }
  };

  if (!canWrapUp(conversation) && phase.kind === "closed") return null;
  const screen = phase.kind === "memo" ? memoScreen(phase.care) : undefined;
  return (
    <>
      <button type="button" className={styles.link} onClick={open}>
        {text.wrapUp}
      </button>
      <Sheet open={phase.kind !== "closed"} title={text.wrapUpTitle} closeLabel={text.close} onClose={close}>
        {/* Announced when it changes: the loading line, then the memo itself. */}
        <div aria-live="polite">
          {phase.kind === "loading" ? <p>{text.wrapUpLoading}</p> : null}
          {phase.kind === "memo" && screen ? (
            <>
              {screen.pointer ? (
                <div className={styles.card}>
                  <p className={styles.cardLead}>{text[screen.pointer]}</p>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => {
                      close();
                      onTalkToSomeone();
                    }}
                  >
                    {text.talkToSomeone}
                  </button>
                </div>
              ) : null}
              <p>{text.wrapUpIntro}</p>
              <p className={styles.memo}>{phase.kimochiMemo}</p>
              <p>{text[screen.advice]}</p>
            </>
          ) : null}
        </div>
        {phase.kind === "memo" && screen ? (
          <div className={styles.memoActions}>
            {screen.copy === "button" ? (
              <button type="button" className={styles.primary} onClick={() => copy(phase.kimochiMemo)}>
                {copied ? text.wrapUpCopied : text.wrapUpCopy}
              </button>
            ) : (
              <p>
                <span>{text.wrapUpCopyWarning}</span>{" "}
                <button type="button" className={styles.link} onClick={() => copy(phase.kimochiMemo)}>
                  {copied ? text.wrapUpCopied : text.wrapUpCopyAnyway}
                </button>
              </p>
            )}
            <p className={styles.visuallyHidden} role="status">
              {copied ? text.wrapUpCopied : ""}
            </p>
          </div>
        ) : null}
        {phase.kind === "failed" ? (
          <div role="alert">
            <p>{failureText(phase.code, text)}</p>
            <button type="button" className={styles.secondary} onClick={open}>
              {text.retry}
            </button>
          </div>
        ) : null}
      </Sheet>
    </>
  );
}
