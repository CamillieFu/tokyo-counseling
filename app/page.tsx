import type { Locale } from "@/core/contracts/chat";
import type { SupportContact } from "@/core/contracts/support";
import { SUPPORT_RESOURCES } from "@/content/support-resources";
import { selectResources, toSupportContact } from "@/core/support/resource";
import { ChatScreen } from "@/ui/chat/ChatScreen";

// The chat screen (05 §9). The verified contacts are bundled into the page here, on the server, so
// the browser looks contacts up by ID and never receives a number from anywhere else (FR5, 03 §3).

const contacts: Record<string, SupportContact> = Object.fromEntries(
  SUPPORT_RESOURCES.map((resource) => [resource.id, toSupportContact(resource)]),
);

const alwaysShown: Record<Locale, string[]> = {
  ja: selectResources(SUPPORT_RESOURCES, { flags: [], teen: false, english: false }),
  en: selectResources(SUPPORT_RESOURCES, { flags: [], teen: false, english: true }),
};

export default function HomePage() {
  return <ChatScreen contacts={contacts} alwaysShown={alwaysShown} />;
}
