import type { DeckSource, MediaKind } from '../db/schema';

/** One file found in an import source, read lazily. */
export interface ImportItem {
  /** Path relative to the source root, '/'-separated (e.g. "Chapter 1/gold.mp4"). */
  path: string;
  size: number;
  mimeType?: string;
  getBlob: (onProgress?: (loaded: number) => void) => Promise<Blob>;
}

/** Manifest written by "Export deck" so titles and notes survive a round trip. */
export interface DeckManifest {
  format: 'learning-cards-deck';
  version: 1;
  name: string;
  group?: string;
  cards: { file?: string; front: string; back?: string; notes?: string }[];
}

export const DECK_MANIFEST_NAME = 'learning-cards-deck.json';
export const BACKUP_MANIFEST_NAME = 'learning-cards-backup.json';

export interface ScannedSource {
  source: DeckSource;
  /** Display name of the source: zip name without extension or folder name ('' if unknown). */
  name: string;
  /** The name is a generic one (e.g. OneDrive's "OneDrive_1_11-26-2026"), not a real title. */
  genericName?: boolean;
  items: ImportItem[];
  /** Paths of files that were not media (shown to the user). */
  skipped: string[];
  manifest?: DeckManifest;
  /** Set when the zip is a full backup rather than a deck. */
  isBackup?: boolean;
}

export interface PlannedCard {
  key: string;
  item?: ImportItem;
  title: string;
  back?: string;
  notes?: string;
  kind?: MediaKind;
  mimeType?: string;
  include: boolean;
  duplicate: boolean;
}

export interface PlannedDeck {
  key: string;
  name: string;
  group?: string;
  cards: PlannedCard[];
}

export interface ImportPlan {
  source: DeckSource;
  sourceName: string;
  decks: PlannedDeck[];
  skipped: string[];
  /** The files sit in more than one subfolder, so "one deck per subfolder" is meaningful. */
  hasSubfolders: boolean;
  /** Every file name starts with an ordering number. */
  allNumbered: boolean;
}

export interface PlanOptions {
  splitByFolder: boolean;
  stripNumbers: boolean;
}
