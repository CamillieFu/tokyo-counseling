"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { LandingText } from "@/i18n/landing";
import { useOnScreen, useStill } from "@/ui/landing/motion";
import { CARD_AFTER, PACE, demoAt, demoScript, segments } from "@/ui/landing/timing";
import styles from "./demo.module.css";

const TILT_VARS = ["--tilt-x", "--tilt-y", "--glare-x", "--glare-y"] as const;

/**
 * A looping conversation that types and streams like the real one, quiet card before the reply.
 * Decorative: screen readers get one sentence; with reduced motion it's the whole conversation, still.
 */
export function HeroDemo({ text }: { text: LandingText["demo"] }) {
  const ref = useRef<HTMLDivElement>(null);
  const onScreen = useOnScreen(ref);
  // Moving on the server (an empty phone), so the first paint never flashes the whole conversation;
  // with reduced motion the CSS never hides anything, so that paint is already complete.
  const still = useStill(false);
  const script = useMemo(() => demoScript(text.turns), [text.turns]);
  const [t, setT] = useState(0);
  // Where the loop was when it paused, so it resumes there instead of starting over.
  const pausedAt = useRef(0);

  useEffect(() => {
    // Plays only while on screen; scrolled away, it pauses (and the browser pauses it in a hidden tab).
    if (!onScreen || still) return;
    let frame = 0;
    const started = performance.now() - pausedAt.current;
    const tick = (now: number) => {
      const elapsed = (now - started) % script.length;
      pausedAt.current = elapsed;
      // Whole characters only: React skips the render when nothing visible has changed.
      setT(elapsed - (elapsed % PACE.perChar));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [onScreen, still, script]);

  const frame = demoAt(script, text.turns, still ? Number.POSITIVE_INFINITY : t);

  /** The tilt follows the mouse; set straight on the element, so moving it never re-renders. */
  function tilt(event: PointerEvent<HTMLDivElement>) {
    if (still || event.pointerType !== "mouse") return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    const values = [-y * 8, x * 10, (x + 0.5) * 100, (y + 0.5) * 100];
    const units = ["deg", "deg", "%", "%"];
    TILT_VARS.forEach((name, index) =>
      event.currentTarget.style.setProperty(name, `${values[index]?.toFixed(2)}${units[index]}`),
    );
  }

  function untilt(event: PointerEvent<HTMLDivElement>) {
    for (const name of TILT_VARS) event.currentTarget.style.removeProperty(name);
  }

  return (
    <div
      ref={ref}
      className={styles.demo}
      role="img"
      aria-label={`${text.label}: ${text.description}`}
      onPointerMove={tilt}
      onPointerLeave={untilt}
    >
      <div className={styles.demoWindow} aria-hidden="true">
        <div className={styles.demoBar}>
          <span className={styles.demoDot} />
          {text.hidamari}
        </div>
        {text.turns.map((turn, index) => (
          <div
            key={index}
            className={turn.who === "you" ? styles.demoYou : styles.demoHidamari}
            data-shown={frame.shown[index]}
            // The card sits between the crisis message and the reply.
            style={{ order: index < CARD_AFTER ? index : index + 1 }}
          >
            {frame.typing === index ? (
              <span className={styles.typing}>
                <span />
                <span />
                <span />
              </span>
            ) : null}
            {segments(turn.text, turn.shift, frame.chars[index] ?? 0).map((part, at) => {
              const content = (
                <>
                  {part.visible}
                  <span className={styles.ghost}>{part.hidden}</span>
                </>
              );
              return part.shift ? (
                <mark key={at} className={styles.shift} data-lit={part.hidden.length === 0}>
                  {content}
                </mark>
              ) : (
                <span key={at}>{content}</span>
              );
            })}
          </div>
        ))}
        <div className={styles.demoCard} data-shown={frame.card} style={{ order: CARD_AFTER }}>
          <strong>{text.cardLead}</strong>
          <ul>
            {text.cardContacts.map((contact) => (
              <li key={contact}>{contact}</li>
            ))}
          </ul>
          <small>{text.cardEmergency}</small>
        </div>
        <span className={styles.glare} />
      </div>
    </div>
  );
}
