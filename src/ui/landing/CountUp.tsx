"use client";

import { useEffect, useRef, useState } from "react";
import { useSeen, useStill } from "@/ui/landing/motion";
import { eased } from "@/ui/landing/timing";
import styles from "./landing.module.css";

const DURATION_MS = 1_200;

/** A number that counts up from zero the first time it's seen; screen readers hear only the final value. */
export function CountUp({
  value,
  suffix = "",
  className,
}: {
  value: number;
  suffix?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useSeen(ref);
  const still = useStill(true);
  // Null until the count starts: the real value shows on the first paint, and without JavaScript.
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    if (!seen || still) return;
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const progress = (now - started) / DURATION_MS;
      setShown(eased(value, progress));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [seen, still, value]);

  return (
    <span ref={ref} className={className}>
      <span aria-hidden="true">
        {still || shown === null ? value : shown}
        {suffix}
      </span>
      <span className={styles.visuallyHidden}>
        {value}
        {suffix}
      </span>
    </span>
  );
}
