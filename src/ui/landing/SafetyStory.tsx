"use client";

import { useEffect, useRef, useState } from "react";
import type { LandingText } from "@/i18n/landing";
import { useStill } from "@/ui/landing/motion";
import { CARD_AFTER } from "@/ui/landing/timing";
import styles from "./landing.module.css";
import story from "./story.module.css";

/**
 * "What happens to one message", told as the page scrolls: the steps scroll past while a pinned phone
 * acts out the one in the middle of the screen. The steps carry the words; the phone is decoration.
 */
export function SafetyStory({ safety, demo }: { safety: LandingText["safety"]; demo: LandingText["demo"] }) {
  const list = useRef<HTMLOListElement>(null);
  const still = useStill(false);
  const [current, setCurrent] = useState(0);
  const active = still ? safety.steps.length - 1 : current;

  useEffect(() => {
    const steps = list.current?.querySelectorAll<HTMLElement>("[data-step]");
    if (!steps || typeof IntersectionObserver === "undefined") return;
    // Only a thin band across the middle of the screen counts, so exactly one step is "on".
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) setCurrent(Number((entry.target as HTMLElement).dataset.step));
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    for (const step of steps) observer.observe(step);
    return () => observer.disconnect();
  }, []);

  const message = demo.turns[CARD_AFTER - 1];
  const reply = demo.turns[CARD_AFTER];
  const on = (step: number) => active >= step;
  return (
    <div className={story.story}>
      <div className={story.stage} aria-hidden="true" data-step={active}>
        <div className={story.phone}>
          <div className={story.you} data-on={on(0)}>
            {message?.text}
          </div>
          <div className={story.lanes} data-on={on(1)}>
            {safety.lanes.map((lane) => (
              <span key={lane} className={story.lane} data-scanning={active === 1} data-checked={on(1)}>
                {lane}
                <span className={story.tick}>✓</span>
              </span>
            ))}
          </div>
          <div className={story.card} data-on={on(2)}>
            <strong>{demo.cardLead}</strong>
            <span>{demo.cardContacts[0]}</span>
            <small>{demo.cardEmergency}</small>
          </div>
          <div className={story.reply} data-on={on(3)}>
            {reply?.text}
          </div>
        </div>
      </div>
      <ol ref={list} className={`${styles.timeline} ${story.steps}`}>
        {safety.steps.map((step, index) => (
          <li key={index} className={styles.step} data-step={index} data-active={index === active}>
            <span className={styles.stepDot} aria-hidden="true">
              {index + 1}
            </span>
            <div>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
