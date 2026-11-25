import Dexie, { type EntityTable } from 'dexie';

export type MediaKind = 'video' | 'audio' | 'image';
/** forward = see the front (word), recall the back (sign). reverse = see the back, name the front. */
export type Direction = 'forward' | 'reverse';
export type StudyMode = 'review' | 'practice';
export type DeckSource = 'zip' | 'folder' | 'files' | 'drive' | 'manual' | 'backup';

export interface Deck {
  id: string;
  name: string;
  /** Optional group label, e.g. the zip name when a zip holds several chapter folders. */
  group?: string;
  source: DeckSource;
  createdAt: number;
  updatedAt: number;
}

export interface Card {
  id: string;
  deckId: string;
  /** The card title - for imported files, derived from the file name. */
  front: string;
  /** Optional text shown on the back (with or without media). */
  back?: string;
  /** Optional extra notes, e.g. a description of the handshape. */
  notes?: string;
  mediaId?: string;
  mediaKind?: MediaKind;
  fileName?: string;
  order: number;
  /** 1 = suspended (excluded from study). Stored as a number so it can be indexed. */
  suspended: 0 | 1;
  createdAt: number;
  updatedAt: number;
}

export interface Media {
  id: string;
  blob: Blob;
  mimeType: string;
  size: number;
  fileName: string;
}

/** Spaced-repetition state for one card in one direction (FSRS fields, dates as epoch ms). */
export interface SrsRecord {
  key: string;
  cardId: string;
  deckId: string;
  dir: Direction;
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: number;
}

export interface Review {
  id?: number;
  cardId: string;
  deckId: string;
  dir: Direction;
  mode: StudyMode;
  /** FSRS rating 1-4 in review mode; 1 (missed) or 3 (knew it) in practice mode. */
  rating: number;
  correct: boolean;
  /** True when this was the first ever review of the card in this direction. */
  isNew: boolean;
  at: number;
  ms: number;
  /** Id of the study session the answer was given in. */
  session?: string;
}

export interface Thumb {
  /** Same id as the media it belongs to. */
  id: string;
  blob: Blob;
}

export interface SettingRow {
  key: string;
  value: unknown;
}

export class LearningCardsDB extends Dexie {
  decks!: EntityTable<Deck, 'id'>;
  cards!: EntityTable<Card, 'id'>;
  media!: EntityTable<Media, 'id'>;
  thumbs!: EntityTable<Thumb, 'id'>;
  srs!: EntityTable<SrsRecord, 'key'>;
  reviews!: EntityTable<Review, 'id'>;
  settings!: EntityTable<SettingRow, 'key'>;

  constructor(name = 'learning-cards') {
    super(name);
    this.version(1).stores({
      decks: 'id, name, group, createdAt',
      cards: 'id, deckId, [deckId+order], mediaId, suspended',
      media: 'id',
      thumbs: 'id',
      srs: 'key, cardId, deckId, due, [deckId+due]',
      reviews: '++id, at, cardId, deckId, mode',
      settings: 'key',
    });
  }
}

export const db = new LearningCardsDB();

export const srsKey = (cardId: string, dir: Direction) => `${cardId}|${dir}`;

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
