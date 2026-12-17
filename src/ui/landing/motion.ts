"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type RefObject } from "react";

// Motion helpers for the landing page: things move only when the person hasn't asked for reduced
// motion (NFR-U2), and only once they're on screen.

const REDUCED = "(prefers-reduced-motion: reduce)";

/** Whether to keep everything still: reduced motion is on, or the browser can't tell what's on screen. */
function stillNow(): boolean {
  return window.matchMedia(REDUCED).matches || typeof IntersectionObserver === "undefined";
}

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * True when the page should be still; follows the setting live if it changes. `onServer` is what the
 * server renders before the browser can tell: pick the value whose first paint needs no undoing.
 */
export function useStill(onServer: boolean): boolean {
  return useSyncExternalStore(subscribe, stillNow, () => onServer);
}

/**
 * A ref for the page: marks every `[data-reveal]` element inside it with `data-visible` once it scrolls
 * into view, so CSS can fade and slide it in. It sets `data-ready` on the page first, and the CSS hides
 * only under `data-ready`, so without JavaScript (or with reduced motion) everything stays visible.
 */
export function useReveal(): (page: HTMLElement | null) => (() => void) | undefined {
  return useCallback((page: HTMLElement | null) => {
    if (!page || stillNow()) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.visible = "true";
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.15 },
    );
    for (const element of page.querySelectorAll<HTMLElement>("[data-reveal]")) observer.observe(element);
    page.dataset.ready = "true";
    return () => observer.disconnect();
  }, []);
}

/** True once `target` has been on screen at least once. */
export function useSeen(target: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = target.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);
  return seen;
}

/** True while `target` is on screen (unlike useSeen, it turns false again when it leaves). */
export function useOnScreen(target: RefObject<HTMLElement | null>): boolean {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const element = target.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry?.isIntersecting ?? false));
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);
  return onScreen;
}
