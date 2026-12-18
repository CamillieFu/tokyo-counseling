import type { Locale } from "@/core/contracts/chat";
import type { SupportContact } from "@/core/contracts/support";
import { MESSAGES } from "@/i18n/messages";
import { QuickExit } from "@/ui/chat/QuickExit";
import { SupportContacts } from "@/ui/chat/SupportContacts";
import styles from "./chat.module.css";

/** The whole app while the kill switch is on (03 §11): no chat, every contact, in both languages. */
export function RestingPage({
  ids,
  contacts,
}: {
  ids: Readonly<Record<Locale, readonly string[]>>;
  contacts: Readonly<Record<string, SupportContact>>;
}) {
  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <h1 className={styles.appName}>{MESSAGES.ja.appName}</h1>
        <QuickExit
          label={`${MESSAGES.ja.quickExit} / ${MESSAGES.en.quickExit}`}
          help={`${MESSAGES.ja.quickExitHelp} ${MESSAGES.en.quickExitHelp}`}
        />
      </header>
      <main className={styles.stillHere}>
        {(["ja", "en"] as const).map((locale) => (
          <section key={locale} lang={locale}>
            <h2 className={styles.stillHereTitle}>{MESSAGES[locale].restingPageTitle}</h2>
            <p>{MESSAGES[locale].restingPageBody}</p>
            <SupportContacts ids={ids[locale]} contacts={contacts} locale={locale} text={MESSAGES[locale]} />
          </section>
        ))}
      </main>
    </div>
  );
}
