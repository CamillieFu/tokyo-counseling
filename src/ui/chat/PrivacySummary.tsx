import type { Messages } from "@/i18n/messages";
import styles from "./chat.module.css";

/** The plain-language summary behind the first-message notice (FR3, NFR-P3); a draft pending legal review. */
export function PrivacySummary({ text, lang }: { text: Messages; lang?: string }) {
  return (
    <div lang={lang}>
      <ul className={styles.privacyPoints}>
        {text.privacyPoints.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <p className={styles.notice}>{text.privacyDraft}</p>
    </div>
  );
}
