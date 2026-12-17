"use client";

import Link from "next/link";
import type { CSSProperties, PointerEvent } from "react";
import type { LandingText } from "@/i18n/landing";
import { HeroDemo } from "@/ui/landing/HeroDemo";
import { HidamariMark } from "@/ui/primitives/HidamariMark";
import styles from "./landing.module.css";

/** A patch of sunlight that follows the mouse: set straight on the element, so it never re-renders. */
function follow(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== "mouse") return;
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--light-x", `${event.clientX - box.left}px`);
  event.currentTarget.style.setProperty("--light-y", `${event.clientY - box.top}px`);
}

/** The title, written in one character at a time; screen readers get it whole. */
function WrittenTitle({ title }: { title: string }) {
  const lines = title.split("\n").map((line) => [...line]);
  // Each character's place in the whole title, so the delay runs on across lines.
  const starts = lines.map((_, index) => lines.slice(0, index).reduce((sum, line) => sum + line.length, 0));
  return (
    <h1 className={styles.heroTitle}>
      <span className={styles.visuallyHidden}>{title}</span>
      <span aria-hidden="true">
        {lines.map((chars, line) => (
          <span key={line} className={styles.titleLine}>
            {chars.map((char, at) => (
              <span
                key={at}
                className={styles.titleChar}
                style={{ "--i": (starts[line] ?? 0) + at } as CSSProperties}
              >
                {char === " " ? "\u00a0" : char}
              </span>
            ))}
          </span>
        ))}
      </span>
    </h1>
  );
}

export function Hero({ text }: { text: LandingText }) {
  return (
    <section className={styles.hero} onPointerMove={follow}>
      <div className={styles.sky} aria-hidden="true">
        <span className={styles.glowA} />
        <span className={styles.glowB} />
        <span className={styles.glowC} />
        <span className={styles.cursorLight} />
      </div>
      <div className={styles.heroInner}>
        <div className={styles.heroCopy}>
          <div className={styles.heroSun} aria-hidden="true">
            <HidamariMark size={96} />
          </div>
          <p className={styles.eyebrow}>{text.hero.eyebrow}</p>
          {/* Keyed by the title, so switching language writes the new one in. */}
          <WrittenTitle key={text.hero.title} title={text.hero.title} />
          <p className={styles.heroLead}>{text.hero.lead}</p>
          <Link replace href="/" className={styles.ctaLarge}>
            {text.hero.cta}
          </Link>
        </div>
        <HeroDemo text={text.demo} />
      </div>
    </section>
  );
}
