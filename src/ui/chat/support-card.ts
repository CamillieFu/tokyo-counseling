import type { SupportContact } from "@/core/contracts/support";

// What the support card itself shows (the full list is in the sheet). No React, so the rule that
// 119/110 never leave the card is testable on its own.

export const CARD_CONTACTS = 4;

/**
 * Emergency numbers first, whatever order arrived: the usual card, the sheet and the support-only
 * screen never depend on the server's order to put 119/110 in reach.
 */
export function emergencyFirst(
  ids: readonly string[],
  contacts: Readonly<Record<string, SupportContact>>,
): string[] {
  const known = ids.filter((id) => contacts[id]);
  const isEmergency = (id: string) => contacts[id]?.tier === "emergency";
  return [...known.filter(isEmergency), ...known.filter((id) => !isEmergency(id))];
}

export interface CardLayout {
  /** Contacts shown as full rows, in the server's order. */
  rows: string[];
  /** On the gentle card: 119/110 as one small line under the rows, always present. */
  emergency: SupportContact[];
  /** The sheet has more than the card shows. */
  more: boolean;
}

/**
 * The usual card shows four contacts, 119/110 first whatever order arrived (FR5). The gentle card, for a passive
 * wish to disappear, shows up to three listening lines as rows and every emergency number in a small
 * line beneath, so 119/110 stay on the card even though the server lists them last.
 */
export function cardLayout(
  ids: readonly string[],
  contacts: Readonly<Record<string, SupportContact>>,
  gentle: boolean,
): CardLayout {
  const known = ids.filter((id) => contacts[id]);
  if (!gentle) {
    const rows = emergencyFirst(known, contacts).slice(0, CARD_CONTACTS);
    return { rows, emergency: [], more: known.length > rows.length };
  }
  const emergency = known.flatMap((id) => {
    const contact = contacts[id];
    return contact?.tier === "emergency" ? [contact] : [];
  });
  const rows = known.filter((id) => contacts[id]?.tier !== "emergency").slice(0, CARD_CONTACTS - 1);
  return { rows, emergency, more: known.length > rows.length + emergency.length };
}
