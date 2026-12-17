import styles from "./sky.module.css";

/**
 * Behind the whole page: the light moves from morning to evening as it scrolls, and a soft sun crosses
 * the sky on an arc. Pure CSS (scroll-driven animations); where unsupported, or with reduced motion, it's
 * a still morning.
 */
export function SunSky() {
  return (
    <div className={styles.sky} aria-hidden="true">
      <span className={styles.morning} />
      <span className={styles.evening} />
      <span className={styles.across}>
        <span className={styles.upDown} />
      </span>
    </div>
  );
}
