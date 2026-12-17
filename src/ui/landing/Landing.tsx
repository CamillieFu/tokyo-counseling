"use client";

import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/core/contracts/chat";
import { LANDING } from "@/i18n/landing";
import { MESSAGES } from "@/i18n/messages";
import { HidamariMark } from "@/ui/primitives/HidamariMark";
import { QuickExit } from "@/ui/chat/QuickExit";
import { CountUp } from "@/ui/landing/CountUp";
import { HeroDemo } from "@/ui/landing/HeroDemo";
import { useReveal } from "@/ui/landing/motion";
import styles from "./landing.module.css";

/**
 * The landing page (/about): what Hidamari is, how it keeps people safe, how it's built, and who made
 * it. The quick exit × (and Esc, via QuickExit) works here as in the chat (FR5.2), and the tab title stays neutral.
 */
// Revealed items are keyed by position, not text: a language switch must keep the same elements, or
// they'd lose the data-visible their reveal set. Every link replaces the history entry, so after a quick
// exit, Back never lands on a Hidamari page (FR5.2).
export function Landing({ initialLocale = "ja" }: { initialLocale?: Locale }) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const text = LANDING[locale];
  const page = useReveal();

  return (
    <div ref={page} className={styles.page} lang={locale}>
      <div className={styles.progress} aria-hidden="true" />
      <header className={styles.header}>
        <Link replace href="/" className={styles.brand}>
          <HidamariMark size={28} />
          <span>陽だまり</span>
        </Link>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => setLocale(locale === "ja" ? "en" : "ja")}
          >
            {text.switchLanguage}
          </button>
          <Link replace href="/" className={styles.cta}>
            {text.backToChat}
          </Link>
          <QuickExit label={MESSAGES[locale].quickExit} help={MESSAGES[locale].quickExitHelp} />
        </div>
      </header>

      <main>
        <section className={styles.hero}>
          <div className={styles.sky} aria-hidden="true">
            <span className={styles.glowA} />
            <span className={styles.glowB} />
            <span className={styles.glowC} />
          </div>
          <div className={styles.heroInner}>
            <div className={styles.heroCopy}>
              <div className={styles.heroSun} aria-hidden="true">
                <HidamariMark size={96} />
              </div>
              <p className={styles.eyebrow}>{text.hero.eyebrow}</p>
              <h1 className={styles.heroTitle}>{text.hero.title}</h1>
              <p className={styles.heroLead}>{text.hero.lead}</p>
              <Link replace href="/" className={styles.ctaLarge}>
                {text.hero.cta}
              </Link>
            </div>
            <HeroDemo text={text.demo} />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="vision">
          <h2 id="vision" className={styles.sectionTitle} data-reveal>
            {text.vision.title}
          </h2>
          <p className={styles.sectionLead} data-reveal>
            {text.vision.lead}
          </p>
          <ol className={styles.cards}>
            {text.vision.points.map((point, index) => (
              <li
                key={index}
                className={styles.card}
                data-reveal
                style={{ transitionDelay: `${index * 90}ms` }}
              >
                <span className={styles.cardNumber} aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3>{point.title}</h3>
                <p>{point.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${styles.section} ${styles.tinted}`} aria-labelledby="safety">
          <h2 id="safety" className={styles.sectionTitle} data-reveal>
            {text.safety.title}
          </h2>
          <p className={styles.sectionLead} data-reveal>
            {text.safety.lead}
          </p>
          <ol className={styles.timeline}>
            {text.safety.steps.map((step, index) => (
              <li
                key={index}
                className={styles.step}
                data-reveal
                style={{ transitionDelay: `${index * 120}ms` }}
              >
                <span className={styles.stepDot} aria-hidden="true">
                  {index + 1}
                </span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                  {index === 1 ? (
                    <div className={styles.lanes} aria-hidden="true">
                      <span className={styles.lane}>rules</span>
                      <span className={styles.lane}>classifier</span>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
          <ul className={styles.extras}>
            {text.safety.extras.map((extra, index) => (
              <li
                key={index}
                className={styles.extra}
                data-reveal
                style={{ transitionDelay: `${index * 90}ms` }}
              >
                <h3>{extra.title}</h3>
                <p>{extra.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="built">
          <h2 id="built" className={styles.sectionTitle} data-reveal>
            {text.built.title}
          </h2>
          <p className={styles.sectionLead} data-reveal>
            {text.built.lead}
          </p>
          <div className={styles.builtGrid}>
            <div className={styles.layersWrap} data-reveal>
              <ol className={styles.layers}>
                {text.built.layers.map((layer) => (
                  <li key={layer.name} className={styles.layer}>
                    <strong>{layer.name}</strong>
                    <span>{layer.detail}</span>
                  </li>
                ))}
              </ol>
              <span className={styles.packet} aria-hidden="true" />
            </div>
            <dl className={styles.stats}>
              {text.built.stats.map((stat, index) => (
                <div key={index} className={styles.stat} data-reveal>
                  <dt>{stat.label}</dt>
                  <dd>
                    <CountUp value={stat.value} suffix={stat.suffix} className={styles.statValue} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <ul className={styles.stack} data-reveal>
            {text.built.stack.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className={styles.noKit} data-reveal>
            {text.built.noKit}
          </p>
        </section>

        <section className={`${styles.section} ${styles.tinted}`} aria-labelledby="founder">
          <div className={styles.founder} data-reveal>
            <h2 id="founder" className={styles.sectionTitle}>
              {text.founder.title}
            </h2>
            <p className={styles.founderName}>{text.founder.name}</p>
            {text.founder.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <p>{text.footer.note}</p>
        <div className={styles.footerLinks}>
          <Link replace href="/">
            {text.backToChat}
          </Link>
          <Link replace href="/privacy">
            {text.footer.privacy}
          </Link>
        </div>
      </footer>
    </div>
  );
}
