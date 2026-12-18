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
  if (code === "rate_limited" || code === "resting" || code === "paused") return text.errors[code];
  return text.wrapUpFailed;
}

/**
 * 「今日はここまで」 (FR13.6): in teen mode, a button that asks for the きもちメモ and shows it in a
 * sheet. For a flagged teen a fixed line points to help first (FR13.11). The memo is never stored,
 * not even in this tab's saved session.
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
  /** Opens the support contacts, once the memo sheet has closed. */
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
  const talkToSomeone = () => {
    close();
    // After this sheet has closed and returned focus to 「今日はここまで」, so the contacts sheet
    // returns focus there too (NFR-U2), whatever order the sheets have on the page.
    setTimeout(onTalkToSomeone, 0);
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
  const talkButton = (
    <button type="button" className={styles.secondary} onClick={talkToSomeone}>
      {text.talkToSomeone}
    </button>
  );
  return (
    <>
      <button type="button" className={styles.link} onClick={open}>
        {text.wrapUp}
      </button>
      <Sheet open={phase.kind !== "closed"} title={text.wrapUpTitle} closeLabel={text.close} onClose={close}>
        {phase.kind === "loading" ? <p role="status">{text.wrapUpLoading}</p> : null}
        {phase.kind === "memo" && screen ? (
          <>
            {/* Announced when it arrives: the line pointing to help, then the memo itself. */}
            <div aria-live="polite">
              {screen.pointer ? <p className={styles.cardLead}>{text[screen.pointer]}</p> : null}
              <p>{text.wrapUpIntro}</p>
              <p className={styles.memo}>{phase.kimochiMemo}</p>
            </div>
            {screen.pointer ? talkButton : null}
            <p>{text[screen.advice]}</p>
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
          </>
        ) : null}
        {phase.kind === "failed" ? (
          <div role="alert">
            <p>{failureText(phase.code, text)}</p>
            <button type="button" className={styles.secondary} onClick={open}>
              {text.retry}
            </button>
            {/* A teen whose card is showing keeps a way to reach someone, even when the memo can't come. */}
            {conversation.support.show ? (
              <>
                <p>{text.wrapUpFailedSupport}</p>
                {talkButton}
              </>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </>
  );
}
