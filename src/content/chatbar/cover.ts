export const COVERED_ATTR = 'data-tce-covered';

/**
 * Keeps the box in layout without showing it: the sender still uses its editor and its button, and
 * both stop working under display:none. Longhands only, because a shorthand cannot be read back
 * reliably. The values are the ones the browser serializes, so they can be compared.
 */
const HIDING: readonly (readonly [name: string, value: string])[] = [
  ['height', '0px'],
  ['min-height', '0px'],
  ['max-height', '0px'],
  ['margin-top', '0px'],
  ['margin-bottom', '0px'],
  ['padding-top', '0px'],
  ['padding-bottom', '0px'],
  ['border-top-width', '0px'],
  ['border-bottom-width', '0px'],
  ['overflow-x', 'hidden'],
  ['overflow-y', 'hidden'],
  ['opacity', '0'],
  ['pointer-events', 'none'],
];

interface Covered {
  footer: HTMLElement;
  hadStyle: boolean;
  hadInert: boolean;
  /** What Teams itself had set inline, to put back. */
  before: { name: string; value: string; priority: string }[];
}

export interface Cover {
  /** Covers `footer` and nothing else; null uncovers. Repairs what the page undid. */
  apply(footer: HTMLElement | null): void;
}

export function createCover(): Cover {
  let current: Covered | null = null;

  function uncover(): void {
    if (!current) return;
    const { footer, hadStyle, hadInert, before } = current;
    current = null;
    footer.removeAttribute(COVERED_ATTR);
    if (!hadInert) footer.removeAttribute('inert');
    for (const [name] of HIDING) footer.style.removeProperty(name);
    for (const { name, value, priority } of before) {
      if (value) footer.style.setProperty(name, value, priority);
    }
    if (!hadStyle && footer.style.length === 0) footer.removeAttribute('style');
  }

  return {
    apply(footer) {
      if (current && current.footer !== footer) uncover();
      if (!footer) return;
      current ??= {
        footer,
        hadStyle: footer.hasAttribute('style'),
        hadInert: footer.hasAttribute('inert'),
        before: HIDING.map(([name]) => ({
          name,
          value: footer.style.getPropertyValue(name),
          priority: footer.style.getPropertyPriority(name),
        })),
      };
      if (!footer.hasAttribute(COVERED_ATTR)) footer.setAttribute(COVERED_ATTR, '');
      if (!footer.hasAttribute('inert')) footer.setAttribute('inert', '');
      for (const [name, value] of HIDING) {
        if (footer.style.getPropertyValue(name) === value && footer.style.getPropertyPriority(name) === 'important') continue;
        footer.style.setProperty(name, value, 'important');
      }
    },
  };
}
