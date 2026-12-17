import type { Metadata } from "next";
import { LOCALES, type Locale } from "@/core/contracts/chat";
import { Landing } from "@/ui/landing/Landing";

// The landing page, reached from the logo in the chat, in the chat's language (?lang=en). The tab
// title stays as neutral as the chat's: someone glancing at the screen sees only "Hidamari".

export const metadata: Metadata = { title: "Hidamari" };

function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

export default async function AboutPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const { lang } = await searchParams;
  return <Landing initialLocale={isLocale(lang) ? lang : "ja"} />;
}
