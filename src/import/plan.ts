import { mediaKindOf, mimeFor } from './media';
import {
  baseName,
  cleanTitle,
  deriveTitle,
  hasNumberPrefix,
  naturalCompare,
  normalizeTitle,
  stripExtension,
} from './deriveTitle';
import type { ImportItem, ImportPlan, PlanOptions, PlannedCard, PlannedDeck, ScannedSource } from './types';

function dirSegments(path: string): string[] {
  const parts = path.split('/').filter(Boolean);
  return parts.slice(0, -1);
}

/**
 * Strips wrapper folders shared by every item (a zip of "Chapter 1/" holds
 * everything under "Chapter 1/"). Returns the stripped prefix segments.
 */
export function commonDirPrefix(paths: string[]): string[] {
  if (paths.length === 0) return [];
  let prefix = dirSegments(paths[0]);
  for (const p of paths.slice(1)) {
    const segs = dirSegments(p);
    let i = 0;
    while (i < prefix.length && i < segs.length && prefix[i] === segs[i]) i++;
    prefix = prefix.slice(0, i);
    if (prefix.length === 0) break;
  }
  return prefix;
}

/** Finds the manifest entry whose relative file path is a suffix of `path` (the zip may add wrapper folders). */
function manifestLookup<T>(byFile: Map<string, T>, path: string): T | undefined {
  const segs = path.split('/').filter(Boolean);
  for (let i = 0; i < segs.length; i++) {
    const hit = byFile.get(segs.slice(i).join('/'));
    if (hit) return hit;
  }
  return undefined;
}

/** Default options for a scanned source: split if there are subfolders, strip numbers if all have them. */
export function defaultPlanOptions(scan: ScannedSource): PlanOptions {
  const plan = buildPlan(scan, { splitByFolder: true, stripNumbers: false });
  return { splitByFolder: plan.hasSubfolders, stripNumbers: plan.allNumbered };
}

export function buildPlan(scan: ScannedSource, opts: PlanOptions): ImportPlan {
  const media = scan.items
    .map((item) => ({ item, kind: mediaKindOf(item.path, item.mimeType) }))
    .filter((x): x is { item: ImportItem; kind: NonNullable<typeof x.kind> } => x.kind !== null)
    .sort((a, b) => naturalCompare(a.item.path, b.item.path));

  const prefix = commonDirPrefix(media.map((m) => m.item.path));
  const wrapperName = prefix.length ? cleanTitle(prefix[prefix.length - 1]) : '';
  const rootName = wrapperName || cleanTitle(scan.name) || 'Deck';

  const relDir = (path: string) => dirSegments(path).slice(prefix.length);
  const folders = new Set(media.map((m) => relDir(m.item.path)[0] ?? ''));
  const hasSubfolders = folders.size > 1;
  const allNumbered =
    media.length > 0 && media.every((m) => hasNumberPrefix(cleanTitle(stripExtension(baseName(m.item.path)))));

  // Titles/notes from an exported deck manifest, keyed by file path relative to the wrapper.
  const manifestByFile = new Map<string, { front: string; back?: string; notes?: string }>();
  for (const c of scan.manifest?.cards ?? []) if (c.file) manifestByFile.set(c.file, c);

  const decks = new Map<string, PlannedDeck>();
  const deckFor = (folder: string): PlannedDeck => {
    const key = opts.splitByFolder ? folder : '';
    let deck = decks.get(key);
    if (!deck) {
      const isSplit = opts.splitByFolder && hasSubfolders;
      deck = {
        key: key || '__root__',
        name: isSplit && folder ? cleanTitle(folder) : scan.manifest?.name || rootName,
        group: isSplit ? wrapperName || (scan.genericName ? undefined : rootName) : scan.manifest?.group,
        cards: [],
      };
      decks.set(key, deck);
    }
    return deck;
  };

  for (const { item, kind } of media) {
    const fromManifest = manifestByFile.size ? manifestLookup(manifestByFile, item.path) : undefined;
    const folder = relDir(item.path)[0] ?? '';
    const card: PlannedCard = {
      key: item.path,
      item,
      title: fromManifest?.front ?? deriveTitle(item.path, opts.stripNumbers),
      back: fromManifest?.back,
      notes: fromManifest?.notes,
      kind,
      mimeType: mimeFor(item.path, item.mimeType),
      include: true,
      duplicate: false,
    };
    deckFor(folder).cards.push(card);
  }

  // Text-only cards from a manifest.
  for (const [i, c] of (scan.manifest?.cards ?? []).entries()) {
    if (c.file) continue;
    deckFor('').cards.push({
      key: `__text__${i}`,
      title: c.front,
      back: c.back,
      notes: c.notes,
      include: true,
      duplicate: false,
    });
  }

  for (const deck of decks.values()) markDuplicates(deck.cards);

  const ordered = [...decks.values()].sort((a, b) =>
    a.key === '__root__' ? -1 : b.key === '__root__' ? 1 : naturalCompare(a.name, b.name),
  );

  return {
    source: scan.source,
    sourceName: rootName,
    decks: ordered,
    skipped: scan.skipped,
    hasSubfolders,
    allNumbered,
  };
}

/** Flags every card whose title repeats an earlier one in the same deck, and excludes it by default. */
export function markDuplicates(cards: PlannedCard[]): void {
  const seen = new Set<string>();
  for (const c of cards) {
    const key = normalizeTitle(c.title);
    c.duplicate = seen.has(key);
    if (c.duplicate) c.include = false;
    seen.add(key);
  }
}

export function planCardCount(plan: ImportPlan): number {
  return plan.decks.reduce((n, d) => n + d.cards.filter((c) => c.include).length, 0);
}

export function planBytes(plan: ImportPlan): number {
  return plan.decks.reduce(
    (n, d) => n + d.cards.reduce((m, c) => m + (c.include && c.item ? c.item.size : 0), 0),
    0,
  );
}
