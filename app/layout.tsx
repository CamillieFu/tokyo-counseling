import type { Metadata, Viewport } from "next";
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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
