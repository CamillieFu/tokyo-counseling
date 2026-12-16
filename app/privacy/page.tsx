import type { Metadata } from "next";
import Link from "next/link";
import styles from "./privacy.module.css";

// The plain-language summary the first-message notice links to (FR3, NFR-P3). A draft: the full
// privacy policy waits on the legal review (docs/legal/legal-review.md, L1a and L5).

export const metadata: Metadata = { title: "Hidamari" };

export default function PrivacyPage() {
  return (
    <main className={styles.page}>
      <h1>陽だまりと、あなたの言葉</h1>
      <ul>
        <li>陽だまりはAIで、人ではありません。</li>
        <li>
          返事を書くために、メッセージは米国のAnthropicに送られます。Anthropicは最大30日間保管し、安全上の確認が必要なものはそれより長く保管することがあります。
        </li>
        <li>陽だまりは会話を保存しません。会話はこのタブの中だけにあり、30分操作がないと消えます。</li>
        <li>陽だまりは誰にも連絡できません。警察や家族などに知らせることもありません。</li>
        <li>「すぐに閉じる」ボタンは痕跡を減らしますが、ブラウザの履歴などをすべて消すことはできません。</li>
      </ul>

      <h1 lang="en">Hidamari and your words</h1>
      <ul lang="en">
        <li>Hidamari is an AI, not a person.</li>
        <li>
          To write replies, your messages are sent to Anthropic in the US. Anthropic keeps them for up to 30
          days, and longer if a message needs a safety review.
        </li>
        <li>
          Hidamari doesn&apos;t store your conversation. It stays in this browser tab and is cleared after 30
          minutes without activity.
        </li>
        <li>Hidamari can&apos;t contact anyone, including the police or your family.</li>
        <li>
          The &ldquo;Leave quickly&rdquo; button reduces traces but can&apos;t remove everything, such as your
          browser history.
        </li>
      </ul>

      <p className={styles.draft}>
        これは要約の下書きです。正式なプライバシーポリシーは法的な確認のあとで公開します。 / This is a draft
        summary; the full privacy policy follows legal review.
      </p>
      <Link href="/">← 陽だまりへ / Back to Hidamari</Link>
    </main>
  );
}
