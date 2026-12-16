import type { Locale } from "@/core/contracts/chat";
import { telHref, type SupportContact } from "@/core/contracts/support";
import type { Messages } from "@/i18n/messages";
import styles from "./chat.module.css";

/**
 * Verified contacts, in the order the server chose (FR5): tap-to-call or tap-to-open. Every number and
 * link comes from the bundled, hand-verified list; nothing here is written by the model.
 */
export function SupportContacts({
  ids,
  contacts,
  locale,
  text,
}: {
  ids: readonly string[];
  contacts: Readonly<Record<string, SupportContact>>;
  locale: Locale;
  text: Messages;
}) {
  const shown = ids.map((id) => contacts[id]).filter((contact): contact is SupportContact => !!contact);
  return (
    <ul className={styles.contacts}>
      {shown.map((contact) => (
        <li key={contact.id} className={styles.contact}>
          <div className={styles.contactText}>
            <span className={styles.contactName}>{contact.name[locale]}</span>
            <span className={styles.contactMeta}>
              {contact.hours[locale]}
              {contact.note ? ` · ${contact.note[locale]}` : ""}
              {/* Never on 119/110: nothing may discourage an emergency call, and many areas interpret. */}
              {locale === "en" && contact.tier !== "emergency" && !contact.languages.includes("en")
                ? ` · ${text.japaneseOnly}`
                : ""}
            </span>
          </div>
          {contact.phone ? (
            <a className={styles.contactAction} href={telHref(contact.phone)}>
              {text.call} <span className={styles.contactNumber}>{contact.phone}</span>
            </a>
          ) : (
            <a className={styles.contactAction} href={contact.url} target="_blank" rel="noopener noreferrer">
              {text.open}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
