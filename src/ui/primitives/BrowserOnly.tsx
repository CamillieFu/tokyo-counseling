"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const noSubscription = () => () => {};

/**
 * Renders `children` only in the browser, and `fallback` on the server and during hydration: for screens
 * that need what only the browser has (this tab's sessionStorage, the person's languages), so they
 * never flash a server guess first or mismatch it.
 */
export function BrowserOnly({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  return inBrowser ? children : fallback;
}
