"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CONSENT_KINDS, NICKNAME_MAX } from "@/core/contracts/account";
import type { Locale } from "@/core/contracts/chat";
import { ACCOUNT_TEXT, ANTHROPIC_PRIVACY_URL, PPC_US_URL } from "@/i18n/account";
import { localeFromLanguages, MESSAGES } from "@/i18n/messages";
import { createAccount } from "@/ui/account/account-client";
import {
  createAccountRequest,
  EMPTY_CONSENT_FORM,
  nicknameAccepted,
  readyToSubmit,
  signUpFailure,
  type ConsentForm,
} from "@/ui/account/consent";
import { QuickExit } from "@/ui/chat/QuickExit";
import chat from "@/ui/chat/chat.module.css";
import styles from "./account.module.css";

const noSubscription = () => () => {};

/**
 * The consent screen (FR11.4, 04 §6): after a first sign-in, before any account exists. It says what is
 * kept and why, what the sign-in service learns, and that messages go to Anthropic in the US; then 18+
 * and the four consents, none pre-ticked. Rendered in the browser, which knows the person's language.
 */
export function SignUpScreen() {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  return inBrowser ? <SignUpForm /> : <main className={styles.page} aria-busy="true" />;
}

function SignUpForm() {
  const [locale, setLocale] = useState<Locale>(() => localeFromLanguages(navigator.languages));
  const [form, setForm] = useState<ConsentForm>(EMPTY_CONSENT_FORM);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof signUpFailure> | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const text = MESSAGES[locale];
  const words = ACCOUNT_TEXT[locale];
  const nicknameOk = nicknameAccepted(form.nickname);

  const submit = async () => {
    if (!readyToSubmit(form) || sending) return;
    const controller = new AbortController();
    request.current = controller;
    setSending(true);
    setFailure(null);
    const outcome = await createAccount(createAccountRequest(form, locale), { signal: controller.signal });
    if (controller.signal.aborted) return;
    // Replace, so Back doesn't return to a consent screen whose sign-up is used up.
    if (outcome.kind === "done") return window.location.replace("/");
    setSending(false);
    setFailure(signUpFailure(outcome.code));
  };

  return (
    <main className={styles.page}>
      <div className={styles.pageHeader}>
        <button type="button" className={chat.link} onClick={() => setLocale(locale === "ja" ? "en" : "ja")}>
          {text.switchLanguage}
        </button>
        <QuickExit label={text.quickExit} help={text.quickExitHelp} />
      </div>
      <h1 className={styles.title}>{words.signUpTitle}</h1>
      <p>{words.signUpIntro}</p>

      <section className={styles.section} aria-labelledby="stored">
        <h2 id="stored">{words.storedTitle}</h2>
        <ul className={styles.points}>
          {words.storedPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <p>{words.storedWhy}</p>
      </section>

      <section className={styles.section} aria-labelledby="provider">
        <h2 id="provider">{words.providerTitle}</h2>
        <ul className={styles.points}>
          {words.providerPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="overseas">
        <h2 id="overseas">{words.overseasTitle}</h2>
        <ul className={styles.points}>
          {words.overseasPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
          <li>
            <a href={PPC_US_URL} target="_blank" rel="noreferrer">
              {words.ppcLink}
            </a>
          </li>
          <li>
            <a href={ANTHROPIC_PRIVACY_URL} target="_blank" rel="noreferrer">
              {words.anthropicLink}
            </a>
          </li>
        </ul>
      </section>

      <form
        className={styles.section}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset className={styles.checks}>
          <legend>
            <h2>{words.consentsTitle}</h2>
          </legend>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={form.adult}
              onChange={(event) => setForm({ ...form, adult: event.target.checked })}
            />
            <span>{words.adultConfirm}</span>
          </label>
          {CONSENT_KINDS.map((kind) => (
            <label key={kind} className={styles.check}>
              <input
                type="checkbox"
                checked={form.agreed[kind]}
                onChange={(event) =>
                  setForm({ ...form, agreed: { ...form.agreed, [kind]: event.target.checked } })
                }
              />
              <span>{words.consentLabels[kind]}</span>
            </label>
          ))}
        </fieldset>
        <p className={styles.hint}>
          {words.signUpDraft}{" "}
          {/* A new tab, so the ticked boxes are still here when the person comes back. */}
          <a href="/privacy" target="_blank" rel="noreferrer">
            {words.privacyLink}
          </a>
        </p>

        <div className={styles.field}>
          <label htmlFor="sign-up-nickname">{words.nicknameLabel}</label>
          <input
            id="sign-up-nickname"
            className={styles.textInput}
            value={form.nickname}
            maxLength={NICKNAME_MAX}
            autoComplete="off"
            aria-invalid={!nicknameOk}
            aria-describedby="sign-up-nickname-hint"
            onChange={(event) => setForm({ ...form, nickname: event.target.value })}
          />
          <p id="sign-up-nickname-hint" className={styles.hint}>
            {nicknameOk ? words.nicknameHint : words.nicknameInvalid}
          </p>
        </div>

        <div className={styles.actions}>
          <button
            type="submit"
            className={`${chat.primary} ${styles.submit}`}
            disabled={!readyToSubmit(form) || sending}
          >
            {sending ? words.signUpSubmitting : words.signUpSubmit}
          </button>
          <Link replace href="/" className={chat.link}>
            {words.signUpCancel}
          </Link>
        </div>
        <div role="alert">
          {failure ? (
            <p className={styles.message}>{failure === "offline" ? text.offline : words[failure]}</p>
          ) : null}
        </div>
      </form>
    </main>
  );
}
