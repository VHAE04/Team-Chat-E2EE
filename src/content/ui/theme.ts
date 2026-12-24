/**
 * Base styles of every shadow root we put in the page. Teams' Fluent design tokens are inherited
 * custom properties, so they reach into a shadow root and follow Teams' light, dark and
 * high-contrast themes; the fallbacks are its light theme.
 */
export const BASE_CSS = `
:host {
  all: initial;
  display: block;
  box-sizing: border-box;
  font: 400 14px/20px "Segoe UI", system-ui, -apple-system, "Noto Sans", sans-serif;
  color: var(--tce-fg);

  --tce-bg: var(--colorNeutralBackground1, #ffffff);
  --tce-bg-soft: var(--colorNeutralBackground3, #f5f5f5);
  --tce-fg: var(--colorNeutralForeground1, #242424);
  --tce-fg-soft: var(--colorNeutralForeground2, #424242);
  --tce-line: var(--colorNeutralStroke1, #d1d1d1);
  --tce-focus: var(--colorStrokeFocus2, #000000);
  --tce-ok: #0b6a3a;
  --tce-ok-bg: #e8f5ee;
  --tce-error: #a4262c;
  --tce-error-bg: #fdf0f0;
  --tce-key: #0f548c;
  --tce-key-bg: #ebf3fc;
}
:host([data-theme="dark"]) {
  --tce-bg: var(--colorNeutralBackground1, #292929);
  --tce-bg-soft: var(--colorNeutralBackground3, #141414);
  --tce-fg: var(--colorNeutralForeground1, #ffffff);
  --tce-fg-soft: var(--colorNeutralForeground2, #d6d6d6);
  --tce-line: var(--colorNeutralStroke1, #666666);
  --tce-focus: var(--colorStrokeFocus2, #ffffff);
  --tce-ok: #6fd19c;
  --tce-ok-bg: #12301f;
  --tce-error: #f4a3a8;
  --tce-error-bg: #3b1416;
  --tce-key: #8ec3f5;
  --tce-key-bg: #0f2a42;
}
:host([hidden]) { display: none; }
*, *::before, *::after { box-sizing: border-box; }
button, input, textarea, select { font: inherit; color: inherit; }
button {
  min-height: 28px;
  padding: 3px 10px;
  border: 1px solid var(--tce-line);
  border-radius: 4px;
  background: var(--tce-bg);
  cursor: pointer;
}
button:hover:not(:disabled) { background: var(--tce-bg-soft); }
button:disabled { opacity: 0.55; cursor: default; }
button.primary { background: var(--tce-ok); border-color: var(--tce-ok); color: var(--tce-bg); font-weight: 600; }
button.primary:hover:not(:disabled) { background: var(--tce-ok); filter: brightness(1.1); }
button.link { min-height: 0; padding: 0; border: 0; background: none; color: var(--tce-key); text-decoration: underline; }
:focus-visible { outline: 2px solid var(--tce-focus); outline-offset: 1px; }
.mono { font-family: Consolas, "Cascadia Mono", ui-monospace, "Liberation Mono", monospace; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; } }
`;

/** Sets data-theme on one of our hosts from the background Teams paints behind `reference`. */
export function syncTheme(host: HTMLElement, reference: Element): void {
  const theme = isDark(reference) ? 'dark' : 'light';
  if (host.getAttribute('data-theme') !== theme) host.setAttribute('data-theme', theme);
}

function isDark(reference: Element): boolean {
  for (let element: Element | null = reference; element; element = element.parentElement) {
    const match = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?/.exec(getComputedStyle(element).backgroundColor);
    if (!match || (match[4] !== undefined && Number(match[4]) < 0.5)) continue;
    const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return 0.299 * r + 0.587 * g + 0.114 * b < 128;
  }
  return false;
}
