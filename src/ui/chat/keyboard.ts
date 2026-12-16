/**
 * True while a Japanese (or any) IME is still converting: Enter then confirms the conversion and Esc
 * cancels it, so neither may send a message or trigger the quick exit. Safari ends composition before
 * keydown but still reports keyCode 229.
 */
export function isImeKeyEvent(event: { isComposing: boolean; keyCode: number }): boolean {
  return event.isComposing || event.keyCode === 229;
}
