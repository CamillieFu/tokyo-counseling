import type { Metadata } from "next";
import Link from "next/link";
import { MESSAGES } from "@/i18n/messages";
import { PrivacySummary } from "@/ui/chat/PrivacySummary";
import { QuickExit } from "@/ui/chat/QuickExit";
import styles from "./privacy.module.css";

// The privacy summary as its own page, for direct links; inside the app it opens as a sheet instead
// (no history entry for Back to return to after a quick exit). Every screen has the quick exit (FR5.2).

export const metadata: Metadata = { title: "Hidamari" };

export default function PrivacyPage() {
  return (
    <main className={styles.page}>
      <div className={styles.exit}>
        <QuickExit
          label={`${MESSAGES.ja.quickExit} / ${MESSAGES.en.quickExit}`}
          help={MESSAGES.ja.quickExitHelp}
        />
      </div>
      <h1>{MESSAGES.ja.privacyTitle}</h1>
      <PrivacySummary text={MESSAGES.ja} lang="ja" />
      <h1 lang="en">{MESSAGES.en.privacyTitle}</h1>
      <PrivacySummary text={MESSAGES.en} lang="en" />
      <Link href="/">
        {MESSAGES.ja.privacyBack} / {MESSAGES.en.privacyBack}
      </Link>
    </main>
  );
}
