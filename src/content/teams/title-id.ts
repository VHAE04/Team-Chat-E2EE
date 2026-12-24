const PREFIX = 'title:';

/** Stands in for the thread id when Teams shows only the name of a chat. */
export function titleId(name: string): string {
  return PREFIX + name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function isTitleId(id: string): boolean {
  return id.startsWith(PREFIX);
}
