"use client";

import Link from "next/link";
import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { Locale } from "@/core/contracts/chat";
import type { SupportContact } from "@/core/contracts/support";
import { localeFromLanguages, MESSAGES } from "@/i18n/messages";
import { runTurn } from "@/ui/chat/client";
import { Composer } from "@/ui/chat/Composer";
import { EMPTY_CONVERSATION, reduce, type SupportState } from "@/ui/chat/conversation";
import { MessageList } from "@/ui/chat/MessageList";
import { quickExit } from "@/ui/chat/quick-exit";
import {
  clearSession,
  idlePhase,
  restoreSession,
  saveConversation,
  wipeConversation,
  type IdlePhase,
} from "@/ui/chat/session";
import { SupportContacts } from "@/ui/chat/SupportContacts";
import { Sheet } from "@/ui/primitives/Sheet";
import styles from "./chat.module.css";

/** How many contacts the inline card shows; the rest are one tap away in the sheet. */
const CARD_CONTACTS = 4;
const IDLE_CHECK_MS = 10_000;

const storage = (): Storage | undefined => {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
};

interface ChatScreenProps {
  contacts: Readonly<Record<string, SupportContact>>;
  /** The contacts the header link shows before anything is flagged, per screen language. */
  alwaysShown: Readonly<Record<Locale, readonly string[]>>;
}

const noSubscription = () => () => {};

/**
 * The conversation lives in this tab's sessionStorage, which only the browser has, so the chat renders
 * there: no flash of the welcome screen before a reloaded conversation, and no mismatch with the server.
 */
export function ChatScreen(props: ChatScreenProps) {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  return inBrowser ? <ChatSession {...props} /> : <div className={styles.screen} aria-busy="true" />;
}

function ChatSession({ contacts, alwaysShown }: ChatScreenProps) {
  // Read once, when the chat first mounts: this tab's conversation, or what the idle wipe left of it.
  const [restored] = useState(() => restoreSession(storage(), Date.now()));
  const [conversation, dispatch] = useReducer(reduce, restored, (initial) =>
    initial.kind === "conversation"
      ? reduce(EMPTY_CONVERSATION, { type: "restore", conversation: initial.conversation })
      : EMPTY_CONVERSATION,
  );
  const [locale, setLocale] = useState<Locale>(() => localeFromLanguages(navigator.languages));
  const [supportOnly, setSupportOnly] = useState<SupportState | null>(
    restored.kind === "supportOnly" ? restored.support : null,
  );
  const [sheet, setSheet] = useState<"support" | "startOver" | null>(null);
  const [idle, setIdle] = useState<IdlePhase>("active");
  const lastActivity = useRef(restored.kind === "conversation" ? restored.lastActivity : 0);
  const turn = useRef<AbortController | null>(null);
  const text = MESSAGES[locale];

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const touch = useCallback(() => {
    lastActivity.current = Date.now();
    setIdle("active");
  }, []);

  useEffect(() => {
    if (supportOnly) return;
    saveConversation(storage(), conversation, lastActivity.current || Date.now());
  }, [conversation, supportOnly]);

  // The idle wipe (01 §8): a gentle warning first, then clear, leaving the contacts if the card was shown.
  useEffect(() => {
    if (conversation.messages.length === 0) return;
    const check = () => {
      const phase = idlePhase(lastActivity.current, Date.now());
      if (phase !== "expired") return setIdle(phase);
      turn.current?.abort();
      const left = wipeConversation(storage(), conversation.support);
      dispatch({ type: "reset" });
      setIdle("active");
      if (left.kind === "supportOnly") setSupportOnly(left.support);
    };
    const timer = setInterval(check, IDLE_CHECK_MS);
    return () => clearInterval(timer);
  }, [conversation.messages.length, conversation.support]);

  // Quick exit on Esc when no sheet is open (FR5.2); an open sheet takes Esc to close itself.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && !document.querySelector("dialog[open]"))
        quickExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const send = (value: string) => {
    if (conversation.status !== "idle" || value.trim() === "") return;
    touch();
    const controller = new AbortController();
    turn.current = controller;
    void runTurn({ text: value, conversation, locale, dispatch, signal: controller.signal });
  };

  const startOver = () => {
    turn.current?.abort();
    clearSession(storage());
    dispatch({ type: "reset" });
    setSupportOnly(null);
    setSheet(null);
  };

  const last = conversation.messages.at(-1);
  // Announced once the reply has finished, not every streamed piece (a live region ignores what was
  // already there on load, so a reloaded conversation isn't read out again).
  const announcement = conversation.status === "idle" && last?.role === "assistant" ? last.content : "";
  const thinking =
    conversation.status === "sending" || (conversation.status === "streaming" && last?.content === "");
  const support = supportOnly ?? conversation.support;
  const sheetIds = support.show ? support.resourceIds : alwaysShown[locale];

  return (
    <div className={styles.screen} onPointerDown={touch} onKeyDown={touch}>
      <header className={styles.header}>
        <h1 className={styles.appName}>{text.appName}</h1>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.link}
            onClick={() => setLocale(locale === "ja" ? "en" : "ja")}
          >
            {text.switchLanguage}
          </button>
          <button type="button" className={styles.supportLink} onClick={() => setSheet("support")}>
            {text.talkToSomeone}
          </button>
          <button
            type="button"
            className={styles.exit}
            onClick={() => quickExit()}
            aria-label={text.quickExit}
            title={text.quickExitHelp}
          >
            ×
          </button>
        </div>
      </header>

      {supportOnly ? (
        <main className={styles.stillHere}>
          <h2 className={styles.stillHereTitle}>{text.supportStillHere}</h2>
          <p>{text.supportStillHereBody}</p>
          <SupportContacts ids={supportOnly.resourceIds} contacts={contacts} locale={locale} text={text} />
          <button type="button" className={styles.secondary} onClick={startOver}>
            {text.newConversation}
          </button>
        </main>
      ) : (
        <main className={styles.main}>
          <MessageList
            messages={conversation.messages}
            thinking={thinking}
            announcement={announcement}
            text={text}
          >
            {conversation.messages.length === 0 ? (
              <section className={styles.welcome}>
                <p className={styles.notice}>
                  {text.notice}{" "}
                  <Link href="/privacy" className={styles.link}>
                    {text.noticeLink}
                  </Link>
                </p>
                <p>{text.welcome}</p>
                <ul className={styles.starters} aria-label={text.startersLabel}>
                  {text.starters.map((starter) => (
                    <li key={starter}>
                      <button type="button" className={styles.starter} onClick={() => send(starter)}>
                        {starter}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {conversation.support.show ? (
              <section className={styles.card} aria-label={text.supportTitle}>
                <p className={styles.cardLead}>{text.supportCardLead}</p>
                <SupportContacts
                  ids={conversation.support.resourceIds.slice(0, CARD_CONTACTS)}
                  contacts={contacts}
                  locale={locale}
                  text={text}
                />
                {conversation.support.resourceIds.length > CARD_CONTACTS ? (
                  <button type="button" className={styles.secondary} onClick={() => setSheet("support")}>
                    {text.seeAll}
                  </button>
                ) : null}
              </section>
            ) : null}
          </MessageList>

          {idle === "warning" ? (
            <div className={styles.banner} role="alert">
              <span>{text.idleWarning}</span>
              <button type="button" className={styles.secondary} onClick={touch}>
                {text.idleContinue}
              </button>
            </div>
          ) : null}
          {conversation.error ? (
            <div className={styles.banner} role="alert">
              <span>{conversation.error === "offline" ? text.offline : text.errors[conversation.error]}</span>
              {conversation.draft ? (
                <button type="button" className={styles.secondary} onClick={() => send(conversation.draft)}>
                  {text.retry}
                </button>
              ) : null}
            </div>
          ) : null}

          <footer className={styles.footer}>
            {conversation.messages.length > 0 ? (
              <button type="button" className={styles.link} onClick={() => setSheet("startOver")}>
                {text.startOver}
              </button>
            ) : null}
            <Composer
              draft={conversation.draft}
              busy={conversation.status !== "idle"}
              text={text}
              onDraft={(value) => dispatch({ type: "draft", text: value })}
              onSend={send}
            />
          </footer>
        </main>
      )}

      <Sheet
        open={sheet === "support"}
        title={text.supportTitle}
        closeLabel={text.close}
        onClose={() => setSheet(null)}
      >
        <p>{text.supportIntro}</p>
        <SupportContacts ids={sheetIds} contacts={contacts} locale={locale} text={text} />
      </Sheet>
      <Sheet
        open={sheet === "startOver"}
        title={text.startOver}
        closeLabel={text.close}
        onClose={() => setSheet(null)}
      >
        <p>{text.startOverConfirm}</p>
        <div className={styles.confirmActions}>
          <button type="button" className={styles.primary} onClick={startOver}>
            {text.startOverYes}
          </button>
          <button type="button" className={styles.secondary} onClick={() => setSheet(null)}>
            {text.startOverNo}
          </button>
        </div>
      </Sheet>
    </div>
  );
}
