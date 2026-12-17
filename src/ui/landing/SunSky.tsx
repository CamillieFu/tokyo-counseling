import type { CSSProperties } from "react";
import styles from "./sky.module.css";

/**
 * Embers rising off the sun: tiny bright points that lift from its rim, waver and flicker out, each at its
 * own place, pace and start, so they come at irregular moments. Fixed numbers rather than Math.random, so the server and the browser agree.
 */
const SPARKS: readonly {
  at: number;
  rise: number;
  sway: number;
  size: number;
  duration: number;
  delay: number;
}[] = [
  { at: -14, rise: 16, sway: 3, size: 2.5, duration: 2.1, delay: 0 },
  { at: 9, rise: 20, sway: -2, size: 2, duration: 2.6, delay: 0.7 },
  { at: -4, rise: 14, sway: 4, size: 3, duration: 1.8, delay: 1.5 },
  { at: 15, rise: 18, sway: -4, size: 2, duration: 2.4, delay: 2.3 },
  { at: -10, rise: 22, sway: 2, size: 2, duration: 2.9, delay: 3.1 },
  { at: 3, rise: 17, sway: -3, size: 2.5, duration: 2.2, delay: 3.8 },
  { at: 12, rise: 13, sway: 3, size: 3, duration: 1.7, delay: 4.6 },
  { at: -16, rise: 19, sway: -2, size: 2, duration: 2.7, delay: 5.2 },
  { at: 6, rise: 21, sway: 4, size: 2, duration: 2.5, delay: 1.1 },
  { at: -7, rise: 15, sway: -4, size: 2.5, duration: 2, delay: 6 },
];

/**
 * Behind the whole page: the light moves from morning to evening as it scrolls, and a soft sun crosses
 * the sky on an arc, sparks bubbling up off it. Pure CSS (scroll-driven animations); where unsupported,
 * or with reduced motion, it's a still morning.
 */
export function SunSky() {
  return (
    <div className={styles.sky} aria-hidden="true">
      <span className={styles.morning} />
      <span className={styles.evening} />
      <span className={styles.across}>
        <span className={styles.upDown}>
          {SPARKS.map((spark, index) => (
            <span
              key={index}
              className={styles.spark}
              style={
                {
                  "--at": `${spark.at}vmin`,
                  "--rise": `${spark.rise}vmin`,
                  "--sway": `${spark.sway}vmin`,
                  "--size": `${spark.size}px`,
                  "--duration": `${spark.duration}s`,
                  "--delay": `${spark.delay}s`,
                } as CSSProperties
              }
            />
          ))}
        </span>
      </span>
    </div>
  );
}
