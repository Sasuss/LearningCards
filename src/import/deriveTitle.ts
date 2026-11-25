export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function stripExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** NFC (macOS stores "č" as "c" + combining caron), underscores to spaces, collapse whitespace. */
export function cleanTitle(s: string): string {
  return s.normalize('NFC').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

// "01 gold", "01_gold" (after cleaning: "01 gold"), "1. gold", "01-gold", "3) gold"
const NUMBER_PREFIX = /^(\d+)(?:\s*[.)\]]\s*|[\s-]+)(?=\S)/;

export function hasNumberPrefix(title: string): boolean {
  return NUMBER_PREFIX.test(title);
}

/** Removes a leading ordering number; never returns an empty title ("1" stays "1"). */
export function stripNumberPrefix(title: string): string {
  const stripped = title.replace(NUMBER_PREFIX, '').trim();
  return stripped.length > 0 ? stripped : title;
}

export function deriveTitle(path: string, stripNumbers = false): string {
  const title = cleanTitle(stripExtension(baseName(path)));
  return stripNumbers ? stripNumberPrefix(title) : title;
}

/** Key used to match cards by title (merging, duplicate detection). */
export function normalizeTitle(title: string): string {
  return cleanTitle(title).toLocaleLowerCase();
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Natural order: "2" before "10", case-insensitive. */
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}
