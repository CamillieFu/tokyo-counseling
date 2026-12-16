// Quick exit (FR5.2): for someone whose phone may be checked by an abuser, a parent or a partner.
// Clears this tab's conversation and *replaces* the page in history with a neutral weather site, so
// Back doesn't return here. It reduces traces but can't remove all of them; the button's help says so.

export const NEUTRAL_URL = "https://tenki.jp/";

export function quickExit(target: Pick<Location, "replace"> = window.location): void {
  try {
    window.sessionStorage.clear();
  } catch {
    // Storage unavailable: nothing was saved there anyway.
  }
  target.replace(NEUTRAL_URL);
}
