import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SignUpScreen } from "@/ui/account/SignUpScreen";
import { accountsOffer } from "../_http/accounts-offer";

// The consent screen (FR11.4, 03 §5), reached after a first sign-in with the pending sign-up cookie.
// Without a database there are no accounts, so there's nothing to consent to here.

export const metadata: Metadata = { title: "Hidamari", robots: { index: false } };

export default function SignUpPage() {
  const offer = accountsOffer();
  if (!offer) notFound();
  return <SignUpScreen signInMethods={offer.signInMethods} />;
}
