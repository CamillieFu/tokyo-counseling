import styles from "./page.module.css";

// Placeholder until the chat screen lands (phase 1, step 4).
export default function HomePage() {
  return (
    <main className={styles.main}>
      <div className={styles.card}>
        <h1 className={styles.title}>陽だまり</h1>
        <p className={styles.lead}>ここで、ゆっくり話してみませんか。</p>
      </div>
    </main>
  );
}
