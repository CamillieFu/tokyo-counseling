import type { AccountsOffer } from "@/core/contracts/account";
import type { Locale } from "@/core/contracts/chat";
import type { SupportContact } from "@/core/contracts/support";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { everyContact, selectResources, toSupportContact } from "@/core/support/resource";
import { getRoot } from "@/composition/root";
import { ChatScreen } from "@/ui/chat/ChatScreen";
import { RestingPage } from "@/ui/chat/RestingPage";

// The chat screen (05 §9). The verified contacts are bundled into the page here, on the server, so
// the browser looks contacts up by ID and never receives a number from anywhere else (FR5, 03 §3).

const contacts: Record<string, SupportContact> = Object.fromEntries(
  SUPPORT_RESOURCES.map((resource) => [resource.id, toSupportContact(resource)]),
);

const alwaysShown: Record<Locale, string[]> = {
  ja: selectResources(SUPPORT_RESOURCES, { flags: [], teen: false, english: false }),
  en: selectResources(SUPPORT_RESOURCES, { flags: [], teen: false, english: true }),
};

/** Every contact, for the kill switch's page: adults' and teens' lines, each language its own. */
const everyContactFor = (english: boolean) => [
  ...new Set([false, true].flatMap((teen) => everyContact(SUPPORT_RESOURCES, { teen, english }))),
];
const everyContactByLocale: Record<Locale, string[]> = {
  ja: everyContactFor(false),
  en: everyContactFor(true),
};

/** The switch, read safely: a root that can't start must never take the contacts down with it. */
function killSwitchOn(): boolean {
  try {
    return getRoot().killSwitchOn();
  } catch {
    return false;
  }
}

/**
 * Which sign-in methods this server offers, or null without accounts (no database), so the chat never
 * asks about an account that can't exist. Real providers join the test sign-in in slice 3.
 */
function accountsOffer(): AccountsOffer | null {
  try {
    const accounts = getRoot().accounts;
    if (!accounts) return null;
    return { signInMethods: accounts.devSignIn ? ["dev"] : [] };
  } catch {
    return null;
  }
}

export default function HomePage() {
  if (killSwitchOn()) return <RestingPage ids={everyContactByLocale} contacts={contacts} />;
  return <ChatScreen contacts={contacts} alwaysShown={alwaysShown} accounts={accountsOffer()} />;
}
