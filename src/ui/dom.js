/**
 * Writes text into the page only when it changed. Setting the same text again still makes the browser
 * lay out and repaint the score display, which costs real time when it happens in every frame.
 */
const last = new WeakMap();
export function setText(element, text) {
  const value = String(text);
  if (last.get(element) === value) return;
  last.set(element, value);
  element.textContent = value;
}

/** Message on your own screen while your car is gone; seconds: left until it is back. */
export const demolishedText = (seconds) => `PATLADIN! ${Math.max(1, Math.ceil(seconds))}`;
