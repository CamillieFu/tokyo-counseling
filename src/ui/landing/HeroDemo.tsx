"use client";

import { useEffect, useRef, useState } from "react";
import type { LandingText } from "@/i18n/landing";
import { useSeen, useStill } from "@/ui/landing/motion";
import { CARD_AFTER, turnShown } from "@/ui/landing/timing";
import styles from "./landing.module.css";

/** Milliseconds before each step: the turns one by one, the card after the crisis message, then a rest. */
const STEP_MS = [900, 1_400, 1_600, 700, 1_300];
const REST_MS = 4_000;

/**
 * A conversation that plays itself on a loop: two messages, then a crisis message, the support card
 * sliding in before the reply, then the reply. Decorative: screen readers get one sentence instead, and
 * with reduced motion it shows the whole conversation, still.
 */
export function HeroDemo({ text }: { text: LandingText["demo"] }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref);
  // Rendered moving (step 0, nothing shown) on the server, so the demo starts empty instead of
  // flashing the whole conversation; with reduced motion the CSS never hides it in the first place.
  const still = useStill(false);
  const [playing, setPlaying] = useState(0);
  const total = text.turns.length + 1; // the turns, plus the card
  const step = still ? total : playing;

  useEffect(() => {
    if (!seen || still) return;
    const timer = setTimeout(
      () => setPlaying((current) => (current >= total ? 0 : current + 1)),
      playing >= total ? REST_MS : (STEP_MS[playing] ?? 1_000),
    );
    return () => clearTimeout(timer);
  }, [seen, still, playing, total]);

  return (
    <div ref={ref} className={styles.demo} role="img" aria-label={`${text.label}: ${text.description}`}>
      <div className={styles.demoWindow} aria-hidden="true">
        {text.turns.map((turn, index) => (
          <div
            key={turn.text}
            className={turn.who === "you" ? styles.demoYou : styles.demoHidamari}
            data-shown={turnShown(index, step)}
          >
            {turn.text}
          </div>
        ))}
        <div className={styles.demoCard} data-shown={step > CARD_AFTER}>
          <strong>{text.cardLead}</strong>
          <ul>
            {text.cardContacts.map((contact) => (
              <li key={contact}>{contact}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
