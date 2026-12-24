/**
 * Setters that touch the DOM only when the value differs. sync() runs after every DOM change, so
 * a write that changes nothing would still wake the observer and run it again.
 */
export function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** null removes the attribute. */
export function setAttr(element: Element, name: string, value: string | null): void {
  if (element.getAttribute(name) === value) return;
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
}

export function setShown(element: HTMLElement, shown: boolean): void {
  if (element.hidden === shown) element.hidden = !shown;
}

/**
 * Marks a button as not usable right now. Not the disabled property, which would drop the keyboard
 * focus each time something runs; the click handlers check for themselves.
 */
export function setDisabled(button: HTMLButtonElement, disabled: boolean): void {
  setAttr(button, 'aria-disabled', disabled ? 'true' : null);
}
