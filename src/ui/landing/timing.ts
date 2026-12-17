// The landing page's motion maths, kept free of React and the browser so it can be tested.

/** The demo's support card comes after this many turns (the crisis message), before the reply. */
export const CARD_AFTER = 3;

/** Ease out: fast at first, settling gently on the value. `progress` runs 0 to 1 and is clamped. */
export function eased(value: number, progress: number): number {
  return Math.round(value * (1 - (1 - Math.min(1, Math.max(0, progress))) ** 3));
}

/** Whether demo turn `index` is showing at `step`: one per step, with the card taking a step of its own. */
export function turnShown(index: number, step: number): boolean {
  return index < CARD_AFTER ? step > index : step > index + 1;
}
