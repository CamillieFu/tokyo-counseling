import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "@/ui/primitives/tokens.css";

// A neutral title: nothing that says "counseling" or "mental health" on a shared screen (FR5.2).
export const metadata: Metadata = {
  title: "Hidamari",
  description: "A quiet place to think out loud.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Rendered per request, so every page carries this response's CSP nonce (05 §7).
export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection();
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
