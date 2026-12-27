"use client";

import { useEffect, useRef, useState } from "react";
import { NICKNAME_MAX, type AccountView } from "@/core/contracts/account";
import type { Locale } from "@/core/contracts/chat";
import type { AccountText } from "@/i18n/account";
import type { Messages } from "@/i18n/messages";
import { deleteEverything, rename, signOut, type AccountChange } from "@/ui/account/account-client";
import { accountFailure, keptUntilDay } from "@/ui/account/account-sheet";
import { nicknameAccepted } from "@/ui/account/consent";
import { Sheet } from "@/ui/primitives/Sheet";
import chat from "@/ui/chat/chat.module.css";
import styles from "./account.module.css";

type Notice = { kind: "saved" } | { kind: "failed"; failure: ReturnType<typeof accountFailure> };

/**
 * The account sheet (05 §9, FR11.6): the nickname, how the person signs in, when an unused account
 * would be deleted, sign out (here or everywhere), and delete everything behind a second confirmation.
 */
export function AccountSheet({
  open,
  account,
  locale,
  text,
  words,
  onClose,
  onRenamed,
  onSignedOut,
  onDeleted,
  onSignInAgain,
}: {
  open: boolean;
  account: AccountView;
  locale: Locale;
  text: Messages;
  words: AccountText;
  onClose: () => void;
  onRenamed: (nickname: string | null) => void;
  onSignedOut: () => void;
  onDeleted: () => void;
  onSignInAgain: () => void;
}) {
  const [nickname, setNickname] = useState(account.nickname ?? "");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const request = useRef<AbortController | null>(null);
  /** The session ended while the sheet was open: it says so, and closing it leaves the person signed out. */
  const ended = useRef(false);
  useEffect(() => () => request.current?.abort(), []);

  const close = () => {
    request.current?.abort();
    setBusy(false);
    setConfirming(false);
    setNotice(null);
    setNickname(account.nickname ?? "");
    if (ended.current) onSignedOut();
    else onClose();
  };

  /** Runs one change at a time; on failure the sheet says why, and an ended session signs out here. */
  const run = async (send: (signal: AbortSignal) => Promise<AccountChange>, done: () => void) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNotice(null);
    const outcome = await send(controller.signal);
    if (controller.signal.aborted) return;
    setBusy(false);
    if (outcome.kind === "done") return done();
    const failure = accountFailure(outcome.code);
    setNotice({ kind: "failed", failure });
    if (failure.signedOut) ended.current = true;
  };

  const nicknameOk = nicknameAccepted(nickname);
  const saveNickname = () =>
    run(
      (signal) => rename(nickname, { signal }),
      () => {
        const saved = nickname.trim();
        setNickname(saved);
        onRenamed(saved === "" ? null : saved);
        setNotice({ kind: "saved" });
      },
    );

  const failureText = (message: ReturnType<typeof accountFailure>["message"]) => {
    if (message === "recentSignIn") return text.errors.recent_sign_in_required;
    if (message === "offline") return text.offline;
    return words[message];
  };

  return (
    <Sheet open={open} title={words.account} closeLabel={text.close} onClose={close}>
      <section className={styles.part}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (nicknameOk && !busy) void saveNickname();
          }}
        >
          <div className={styles.field}>
            <label htmlFor="account-nickname">{words.nicknameLabel}</label>
            <input
              id="account-nickname"
              className={styles.textInput}
              value={nickname}
              maxLength={NICKNAME_MAX}
              autoComplete="off"
              aria-invalid={!nicknameOk}
              aria-describedby="account-nickname-hint"
              onChange={(event) => setNickname(event.target.value)}
            />
            <p id="account-nickname-hint" className={styles.hint}>
              {nicknameOk ? words.nicknameHint : words.nicknameInvalid}
            </p>
          </div>
          <button
            type="submit"
            className={`${chat.secondary} ${styles.submit}`}
            disabled={busy || !nicknameOk}
          >
            {words.save}
          </button>
        </form>
        <p>
          {words.signedInWith}
          {words.listColon}
          {account.providers.map((provider) => words.providerNames[provider]).join(words.listSeparator)}
        </p>
        <p className={styles.hint}>
          {words.keptUntil.replace("{date}", keptUntilDay(account.keptUntil, locale))}
        </p>
      </section>

      <section className={styles.part}>
        <div className={styles.actions}>
          <button
            type="button"
            className={chat.secondary}
            disabled={busy}
            onClick={() => run((signal) => signOut(false, { signal }), onSignedOut)}
          >
            {words.signOut}
          </button>
          <button
            type="button"
            className={chat.secondary}
            disabled={busy}
            onClick={() => run((signal) => signOut(true, { signal }), onSignedOut)}
          >
            {words.signOutEverywhere}
          </button>
        </div>
        <p className={styles.hint}>{words.signOutEverywhereHint}</p>
      </section>

      <section className={styles.part} aria-labelledby="account-delete-title">
        <h3 id="account-delete-title">{words.deleteTitle}</h3>
        <p>{words.deleteBody}</p>
        {confirming ? (
          <>
            <p>
              <strong>{words.deleteConfirm}</strong>
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={chat.primary}
                disabled={busy}
                onClick={() => run((signal) => deleteEverything({ signal }), onDeleted)}
              >
                {words.deleteYes}
              </button>
              <button
                type="button"
                className={chat.secondary}
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                {words.deleteNo}
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            className={chat.secondary}
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            {words.deleteStart}
          </button>
        )}
      </section>

      <div role="status">
        {notice?.kind === "saved" ? <p className={styles.message}>{words.saved}</p> : null}
      </div>
      <div role="alert">
        {notice?.kind === "failed" ? (
          <div className={styles.message}>
            <p>{failureText(notice.failure.message)}</p>
            {notice.failure.signInAgain ? (
              <button type="button" className={chat.secondary} onClick={onSignInAgain}>
                {words.signInAgain}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
