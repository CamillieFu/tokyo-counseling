import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRoot } from "@/composition/root";
import { SignUpScreen } from "@/ui/account/SignUpScreen";

// The consent screen (FR11.4, 03 §5), reached after a first sign-in with the pending sign-up cookie.
// Without a database there are no accounts, so there's nothing to consent to here.

export const metadata: Metadata = { title: "Hidamari", robots: { index: false } };

function accountsAvailable(): boolean {
  try {
    return getRoot().accounts !== null;
  } catch {
    return false;
  }
}

export default function SignUpPage() {
  if (!accountsAvailable()) notFound();
  return <SignUpScreen />;
}
