"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Messages } from "@/i18n/messages";
import type { UiMessage } from "@/ui/chat/conversation";
import styles from "./chat.module.css";

/**
 * The conversation, following new text to the bottom unless the person has scrolled up to read.
 * Finished replies are announced once through a polite live region (NFR-U2), not every streamed piece.
 */
export function MessageList({
  messages,
  thinking,
  announcement,
  text,
  holdScroll = false,
  children,
}: {
  messages: readonly UiMessage[];
  thinking: boolean;
  announcement: string;
  text: Messages;
  /** Stop following new content to the bottom (something above it is to be read first). */
  holdScroll?: boolean;
  /** Shown after the messages: the support card, when there is one. */
  children?: ReactNode;
}) {
  const end = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastContent = messages.at(-1)?.content;

  useEffect(() => {
    if (following.current && !holdScroll) end.current?.scrollIntoView({ block: "end" });
  }, [messages.length, lastContent, thinking, children, holdScroll]);

  const onScroll = () => {
    const el = list.current;
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  return (
    <div ref={list} className={styles.messages} onScroll={onScroll}>
      {messages.map((message, index) =>
        message.content === "" ? null : (
          <div key={index} className={message.role === "user" ? styles.user : styles.assistant}>
            <span className={styles.visuallyHidden}>
              {message.role === "user" ? text.youName : text.assistantName}:{" "}
            </span>
            {message.content}
            {message.cutOff ? <span className={styles.cutOff}> {text.cutOff}</span> : null}
          </div>
        ),
      )}
      {thinking ? (
        <div className={styles.thinking} role="status">
          {text.thinking}
        </div>
      ) : null}
      {children}
      <div className={styles.visuallyHidden} aria-live="polite">
        {announcement}
      </div>
      <div ref={end} />
    </div>
  );
}
