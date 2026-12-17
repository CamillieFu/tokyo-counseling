import type { LandingText } from "@/i18n/landing";
import { HidamariMark } from "@/ui/primitives/HidamariMark";
import styles from "./checkin.module.css";
import page from "./landing.module.css";

/**
 * Check-ins (FR12): a small step chosen today, a notification later that gives nothing away, and a
 * gentle question next time. Three scenes on a line of days; they appear in turn as the section scrolls in.
 */
export function CheckIns({ text }: { text: LandingText["checkIn"] }) {
  return (
    <section className={`${page.section} ${page.tinted}`} aria-labelledby="check-in">
      <h2 id="check-in" className={page.sectionTitle} data-reveal>
        {text.title}
      </h2>
      <p className={page.sectionLead} data-reveal>
        {text.lead}
      </p>

      <div className={styles.days} data-reveal>
        <span className={styles.track} aria-hidden="true">
          <span className={styles.traveller} />
        </span>
        <ol className={styles.scenes}>
          <li className={styles.scene}>
            <span className={styles.when}>{text.today.when}</span>
            <div className={styles.screen}>
              <p className={styles.hidamari}>{text.today.offer}</p>
              <p className={styles.you}>{text.today.accept}</p>
              <p className={styles.saved}>
                <span aria-hidden="true">✓ </span>
                {text.today.saved}
              </p>
            </div>
          </li>
          <li className={styles.scene}>
            <span className={styles.when}>{text.later.when}</span>
            <div className={styles.lockScreen}>
              <div className={styles.notification}>
                <HidamariMark size={22} />
                <div>
                  <p className={styles.notificationHead}>
                    <strong>{text.later.app}</strong>
                    <span>{text.later.now}</span>
                  </p>
                  <p>{text.later.notice}</p>
                </div>
              </div>
              <p className={styles.note}>{text.later.note}</p>
            </div>
          </li>
          <li className={styles.scene}>
            <span className={styles.when}>{text.next.when}</span>
            <div className={styles.screen}>
              <p className={styles.hidamari}>{text.next.ask}</p>
              {/* Check-ins always carry the way to people (FR12.6). */}
              <p className={styles.support}>{text.next.support}</p>
            </div>
          </li>
        </ol>
      </div>

      <ul className={styles.points}>
        {text.points.map((point, index) => (
          <li key={index} className={styles.point} data-reveal style={{ transitionDelay: `${index * 90}ms` }}>
            <h3>{point.title}</h3>
            <p>{point.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
