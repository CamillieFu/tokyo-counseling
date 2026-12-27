"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { AccountsOffer } from "@/core/contracts/account";
import type { Locale } from "@/core/contracts/chat";
import { telHref, type SupportContact } from "@/core/contracts/support";
import { ACCOUNT_TEXT } from "@/i18n/account";
import { localeFromLanguages, MESSAGES, type Messages } from "@/i18n/messages";
import { loadAccount, type AccountStatus } from "@/ui/account/account-client";
import { AccountSheets, type AccountSheetName } from "@/ui/account/AccountSheets";
import { offersSignIn } from "@/ui/account/sign-in-offer";
import { runTurn } from "@/ui/chat/client";
import { Composer } from "@/ui/chat/Composer";
import {
  bannerLines,
  EMPTY_CONVERSATION,
  isResting,
  noticeInChat,
  reduce,
  type BannerLine,
  type SupportState,
} from "@/ui/chat/conversation";
import { MessageList } from "@/ui/chat/MessageList";
import { PrivacySummary } from "@/ui/chat/PrivacySummary";
import { QuickExit } from "@/ui/chat/QuickExit";
import { quickExit } from "@/ui/chat/quick-exit";
import {
  clearSession,
  idlePhase,
  restoreSession,
  saveConversation,
  touchSession,
  wipeConversation,
  type IdlePhase,
} from "@/ui/chat/session";
import { SupportContacts } from "@/ui/chat/SupportContacts";
import { cardLayout, emergencyFirst } from "@/ui/chat/support-card";
import { WrapUp } from "@/ui/chat/WrapUp";
import { BrowserOnly } from "@/ui/primitives/BrowserOnly";
import { HidamariMark } from "@/ui/primitives/HidamariMark";
import { Sheet } from "@/ui/primitives/Sheet";
import styles from "./chat.module.css";

function bannerText(line: BannerLine, text: Messages): string {
  switch (line) {
    case "offline":
    case "unavailableWithSupport":
    case "restingCrisisChat":
    case "draftKept":
      return text[line];
    default:
      return text.errors[line];
  }
}

const IDLE_CHECK_MS = 10_000;
/** How often reading or typing (without sending) is recorded, so a reload keeps an active conversation. */
const TOUCH_SAVE_MS = 30_000;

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
  /** The sign-in methods on offer, or null when there are no accounts here (no database). */
  accounts: AccountsOffer | null;
}

/**
 * The conversation lives in this tab's sessionStorage, which only the browser has, so the chat renders
 * there: no flash of the welcome screen before a reloaded conversation, and no mismatch with the server.
 */
export function ChatScreen(props: ChatScreenProps) {
  return (
    <BrowserOnly fallback={<div className={styles.screen} aria-busy="true" />}>
      <ChatSession {...props} />
    </BrowserOnly>
  );
}

function ChatSession({ contacts, alwaysShown, accounts }: ChatScreenProps) {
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
  const [sheet, setSheet] = useState<"support" | "startOver" | "privacy" | AccountSheetName | null>(null);
  const [account, setAccount] = useState<AccountStatus>({ kind: "unknown" });
  const [idle, setIdle] = useState<IdlePhase>("active");
  const lastActivity = useRef(restored.kind === "conversation" ? restored.lastActivity : 0);
  const turn = useRef<AbortController | null>(null);
  const lastTouchSaved = useRef(0);
  /** Set by the quick exit: nothing may be written back to storage once the person has left. */
  const exiting = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const text = MESSAGES[locale];
  const words = ACCOUNT_TEXT[locale];

  // Leaving the screen (another page, unmount) stops the reply, so it can't finish half-saved.
  useEffect(() => () => turn.current?.abort(), []);

  useEffect(() => {
    if (!accounts) return;
    const controller = new AbortController();
    void loadAccount({ signal: controller.signal }).then((status) => {
      if (!controller.signal.aborted) setAccount(status);
    });
    return () => controller.abort();
  }, [accounts]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const touch = useCallback(() => {
    const now = Date.now();
    lastActivity.current = now;
    setIdle("active");
    if (now - lastTouchSaved.current > TOUCH_SAVE_MS && !exiting.current) {
      lastTouchSaved.current = now;
      touchSession(storage(), now);
    }
  }, []);

  useEffect(() => {
    if (supportOnly || exiting.current) return;
    saveConversation(storage(), conversation, lastActivity.current || Date.now());
  }, [conversation, supportOnly]);

  /** Quick exit from the chat: stop the reply and every save first, so nothing is written back afterwards. */
  const leave = useCallback(() => {
    exiting.current = true;
    turn.current?.abort();
    quickExit();
  }, []);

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

  /** `fromDraft`: sent from the box (which then empties); a starter tap keeps whatever was typed. */
  const send = (value: string, fromDraft: boolean) => {
    if (conversation.status !== "idle" || value.trim() === "") return;
    touch();
    const controller = new AbortController();
    turn.current = controller;
    void runTurn({ text: value, fromDraft, conversation, locale, dispatch, signal: controller.signal });
  };

  const startOver = () => {
    turn.current?.abort();
    clearSession(storage());
    dispatch({ type: "reset" });
    setSupportOnly(null);
    setSheet(null);
    // The 「はじめから」 button that opened the sheet is gone now; put focus somewhere useful.
    requestAnimationFrame(() => input.current?.focus());
  };

  /**
   * After delete everything, this tab's conversation goes too (04 §9), as with the idle wipe: if the
   * support card was showing, its contacts stay on the "support is still here" screen.
   */
  const afterDeletion = () => {
    turn.current?.abort();
    const left = wipeConversation(storage(), supportOnly ?? conversation.support);
    dispatch({ type: "reset" });
    setSupportOnly(left.kind === "supportOnly" ? left.support : null);
    setAccount({ kind: "signed_out" });
    setSheet("deleted");
  };
  /** When the button that opened a sheet is gone (sign out, delete), focus goes back to the composer. */
  const focusComposer = () => requestAnimationFrame(() => input.current?.focus());

  const last = conversation.messages.at(-1);
  // Announced once the reply has finished, not every streamed piece (a live region ignores what was
  // already there on load, so a reloaded conversation isn't read out again).
  // The card appearing is announced too, so a screen-reader user in crisis knows it's there mid-reply.
  // A trailing space on odd turns makes an identical reply (such as the refusal line) a change again.
  const repeat = conversation.messages.length % 4 === 0 ? "" : " ";
  const announcement =
    conversation.status !== "idle"
      ? conversation.support.show
        ? text.supportAppeared
        : ""
      : last?.role === "assistant"
        ? `${last.content}${repeat}`
        : "";
  const thinking =
    conversation.status === "sending" || (conversation.status === "streaming" && last?.content === "");
  const support = supportOnly ?? conversation.support;
  const sheetIds = support.show ? support.resourceIds : alwaysShown[locale];
  // Only contacts this page knows; the gentle card keeps 119/110 to one small line (FR5).
  const card = cardLayout(conversation.support.resourceIds, contacts, conversation.support.gentle === true);
  // No Retry while Hidamari rests; the contacts stay one tap away.
  const resting = isResting(conversation.error);
  const chatShown = conversation.support.resourceIds.some((id) => contacts[id]?.channel === "chat");
  const notice = bannerLines(conversation, chatShown)
    .map((line) => bannerText(line, text))
    .join(text.sentenceSeparator);
  const inChat = noticeInChat(conversation);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // The note, not the bottom of a tall card below it, is what to read first.
  useEffect(() => {
    if (inChat) noticeRef.current?.scrollIntoView({ block: "start" });
  }, [inChat]);
  const offerSupport =
    conversation.error === "offline" ||
    conversation.error === "internal" ||
    conversation.error === "upstream_unavailable" ||
    resting;
  const signInOffered = offersSignIn({
    accounts,
    account,
    mode: conversation.mode,
    supportOnly: supportOnly !== null,
  });
  const signInButton = (
    <button type="button" className={styles.link} onClick={() => setSheet("signIn")}>
      {words.signIn}
    </button>
  );

  return (
    <div className={styles.screen} onPointerDown={touch} onKeyDown={touch}>
      <header className={styles.header}>
        <h1 className={styles.appName}>
          <Link
            replace
            href={`/about?lang=${locale}`}
            className={styles.appLink}
            aria-label={text.aboutLabel}
          >
            <HidamariMark size={30} />
            {text.appName}
          </Link>
        </h1>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.link}
            onClick={() => setLocale(locale === "ja" ? "en" : "ja")}
          >
            {text.switchLanguage}
          </button>
          {account.kind === "signed_in" ? (
            <button type="button" className={styles.link} onClick={() => setSheet("account")}>
              {words.account}
            </button>
          ) : signInOffered ? (
            signInButton
          ) : null}
          <button type="button" className={styles.supportLink} onClick={() => setSheet("support")}>
            {text.talkToSomeone}
          </button>
          <QuickExit label={text.quickExit} help={text.quickExitHelp} onExit={leave} />
        </div>
      </header>

      {supportOnly ? (
        <main className={styles.stillHere}>
          <h2 className={styles.stillHereTitle}>{text.supportStillHere}</h2>
          <p>{text.supportStillHereBody}</p>
          <SupportContacts
            ids={emergencyFirst(supportOnly.resourceIds, contacts)}
            contacts={contacts}
            locale={locale}
            text={text}
          />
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
            holdScroll={inChat}
          >
            {/* After a first message that couldn't be answered, the note replaces the welcome. */}
            {conversation.messages.length === 0 && !inChat ? (
              <section className={styles.welcome}>
                <HidamariMark size={64} />
                <p className={styles.welcomeText}>{text.welcome}</p>
                <ul className={styles.starters} aria-label={text.startersLabel}>
                  {text.starters.map((starter) => (
                    <li key={starter}>
                      <button type="button" className={styles.starter} onClick={() => send(starter, false)}>
                        {starter}
                      </button>
                    </li>
                  ))}
                </ul>
                {/* One quiet line, still before the first message (FR3, NFR-P3); the rest is in the sheet. */}
                <p className={styles.notice}>
                  {text.noticeShort}{" "}
                  {/* A sheet, not a page: no history entry for Back to return to after a quick exit. */}
                  <button type="button" className={styles.link} onClick={() => setSheet("privacy")}>
                    {text.noticeLink}
                  </button>
                </p>
                <p className={styles.notice}>{text.quickExitHint}</p>
                {signInOffered ? (
                  <p className={styles.notice}>
                    {words.signInInvite} {signInButton}
                  </p>
                ) : null}
              </section>
            ) : null}
            {inChat ? (
              <p ref={noticeRef} className={styles.chatNotice} role="alert">
                {notice}
              </p>
            ) : null}
            {conversation.support.show ? (
              <section className={styles.card} aria-label={text.supportTitle}>
                <p className={styles.cardLead}>
                  {conversation.support.forSomeoneElse
                    ? text.supportCardLeadOther
                    : conversation.support.gentle
                      ? text.supportCardLeadGentle
                      : text.supportCardLead}
                </p>
                <SupportContacts ids={card.rows} contacts={contacts} locale={locale} text={text} />
                {card.emergency.length > 0 ? (
                  <p className={styles.emergencyLine}>
                    {text.emergencyLine}{" "}
                    {card.emergency.map((contact, index) => (
                      <Fragment key={contact.id}>
                        {index > 0 ? " · " : null}
                        {contact.phone ? (
                          <a
                            className={styles.emergencyCall}
                            href={telHref(contact.phone)}
                            aria-label={`${contact.name[locale]}: ${text.call} ${contact.phone}`}
                          >
                            {contact.phone}
                          </a>
                        ) : null}
                      </Fragment>
                    ))}
                  </p>
                ) : null}
                {card.more ? (
                  <button type="button" className={styles.secondary} onClick={() => setSheet("support")}>
                    {text.seeAll}
                  </button>
                ) : null}
              </section>
            ) : null}
          </MessageList>

          {idle === "warning" ? (
            <div className={styles.banner} role="status">
              <span>{text.idleWarning}</span>
              <button type="button" className={styles.secondary} onClick={touch}>
                {text.idleContinue}
              </button>
            </div>
          ) : null}
          {conversation.error && !inChat ? (
            <div className={styles.banner} role="alert">
              <span>{notice}</span>
              {conversation.draft && !resting ? (
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => send(conversation.draft, true)}
                >
                  {text.retry}
                </button>
              ) : null}
              {/* Phone links work without a connection: help stays one tap away when chat can't. */}
              {offerSupport ? (
                <button type="button" className={styles.secondary} onClick={() => setSheet("support")}>
                  {text.talkToSomeone}
                </button>
              ) : null}
            </div>
          ) : null}

          <footer className={styles.footer}>
            {conversation.messages.length > 0 ? (
              <div className={styles.footerActions}>
                <WrapUp
                  conversation={conversation}
                  locale={locale}
                  text={text}
                  onTalkToSomeone={() => setSheet("support")}
                />
                <button type="button" className={styles.link} onClick={() => setSheet("startOver")}>
                  {text.startOver}
                </button>
              </div>
            ) : null}
            <Composer
              draft={conversation.draft}
              busy={conversation.status !== "idle"}
              text={text}
              onDraft={(value) => dispatch({ type: "draft", text: value })}
              onSend={(value) => send(value, true)}
              ref={input}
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
        <SupportContacts
          ids={emergencyFirst(sheetIds, contacts)}
          contacts={contacts}
          locale={locale}
          text={text}
        />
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
      <Sheet
        open={sheet === "privacy"}
        title={text.privacyTitle}
        closeLabel={text.close}
        onClose={() => setSheet(null)}
      >
        <PrivacySummary text={text} />
      </Sheet>
      <AccountSheets
        open={sheet === "signIn" || sheet === "account" || sheet === "deleted" ? sheet : null}
        accounts={accounts}
        account={account}
        locale={locale}
        text={text}
        words={words}
        onOpen={setSheet}
        onClose={() => setSheet(null)}
        onAccount={setAccount}
        onDeleted={afterDeletion}
        onFocusLost={focusComposer}
      />
    </div>
  );
}
