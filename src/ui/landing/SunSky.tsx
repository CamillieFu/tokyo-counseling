import type { CSSProperties } from "react";
import styles from "./sky.module.css";

/**
 * Sparks glinting off the sun: each flies its own way (mostly up), at its own size, pace and start, so
 * they bubble out at irregular moments. Fixed numbers rather than Math.random, so the server and the browser agree.
 */
const SPARKS: readonly { dx: number; dy: number; size: number; duration: number; delay: number }[] = [
  { dx: -14, dy: -16, size: 7, duration: 3.1, delay: 0 },
  { dx: 12, dy: -12, size: 6, duration: 4.3, delay: 1.7 },
  { dx: 20, dy: -4, size: 8, duration: 3.7, delay: 0.9 },
  { dx: -20, dy: 2, size: 5, duration: 5.2, delay: 2.9 },
  { dx: 4, dy: -20, size: 6, duration: 4.6, delay: 3.6 },
  { dx: -8, dy: 12, size: 5, duration: 3.4, delay: 4.4 },
  { dx: 16, dy: 10, size: 5, duration: 4.9, delay: 0.4 },
  { dx: -16, dy: -8, size: 6, duration: 3.9, delay: 5.3 },
  { dx: -2, dy: -14, size: 9, duration: 5.6, delay: 2.2 },
  { dx: 10, dy: 16, size: 5, duration: 4.1, delay: 6.1 },
  { dx: 22, dy: -14, size: 6, duration: 3.3, delay: 3.1 },
  { dx: -22, dy: -18, size: 7, duration: 4.7, delay: 6.8 },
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
                  "--dx": `${spark.dx}vmin`,
                  "--dy": `${spark.dy}vmin`,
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
