import { srsKey, type Card, type Direction, type SrsRecord } from '../db/schema';
import type { DirectionChoice } from '../db/settings';

export interface QueueItem {
  cardId: string;
  deckId: string;
  dir: Direction;
  isNew: boolean;
}

export type Rng = () => number;

export function shuffle<T>(arr: T[], rng: Rng = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function directionsFor(choice: DirectionChoice): Direction[] {
  return choice === 'both' ? ['forward', 'reverse'] : [choice];
}

/** Active cards in deck order (by the given deck id order, then card order). */
export function sortCards(cards: Card[], deckOrder: string[]): Card[] {
  const rank = new Map(deckOrder.map((id, i) => [id, i]));
  return cards
    .filter((c) => !c.suspended)
    .sort((a, b) => (rank.get(a.deckId) ?? Infinity) - (rank.get(b.deckId) ?? Infinity) || a.order - b.order);
}

export interface ReviewQueueInput {
  cards: Card[];
  deckOrder: string[];
  srs: Map<string, SrsRecord>;
  dirs: Direction[];
  /** Cards due before this time (end of the current study day) are included. */
  dueBy: number;
  newRemaining: number;
  reviewRemaining: number;
  shuffle: boolean;
  newOrder: 'deck' | 'random';
  /** 0 = no limit */
  limit: number;
  rng?: Rng;
}

export function buildReviewQueue(input: ReviewQueueInput): QueueItem[] {
  const rng = input.rng ?? Math.random;
  const cards = sortCards(input.cards, input.deckOrder);

  let due: (QueueItem & { due: number })[] = [];
  for (const c of cards) {
    for (const dir of input.dirs) {
      const rec = input.srs.get(srsKey(c.id, dir));
      if (rec && rec.due <= input.dueBy) due.push({ cardId: c.id, deckId: c.deckId, dir, isNew: false, due: rec.due });
    }
  }
  due.sort((a, b) => a.due - b.due);
  due = due.slice(0, Math.max(0, input.reviewRemaining));

  // New cards: at most one direction per card per session (the other one comes another day).
  const inSession = new Set(due.map((d) => d.cardId));
  let fresh: QueueItem[] = [];
  const newCards = input.newOrder === 'random' ? shuffle(cards, rng) : cards;
  for (const c of newCards) {
    if (inSession.has(c.id)) continue;
    const dir = input.dirs.find((d) => !input.srs.has(srsKey(c.id, d)));
    if (!dir) continue;
    fresh.push({ cardId: c.id, deckId: c.deckId, dir, isNew: true });
    inSession.add(c.id);
  }
  fresh = fresh.slice(0, Math.max(0, input.newRemaining));

  const limit = input.limit > 0 ? input.limit : Infinity;
  const dueTaken: QueueItem[] = due.slice(0, limit).map(({ due: _due, ...q }) => q);
  const freshTaken = fresh.slice(0, Math.max(0, limit - dueTaken.length));

  return input.shuffle ? shuffle([...dueTaken, ...freshTaken], rng) : [...dueTaken, ...freshTaken];
}

export interface PracticeQueueInput {
  cards: Card[];
  deckOrder: string[];
  direction: DirectionChoice;
  shuffle: boolean;
  limit: number;
  /** When set, only these card ids are drilled. */
  only?: Set<string>;
  rng?: Rng;
}

export function buildPracticeQueue(input: PracticeQueueInput): QueueItem[] {
  const rng = input.rng ?? Math.random;
  let cards = sortCards(input.cards, input.deckOrder);
  if (input.only) cards = cards.filter((c) => input.only!.has(c.id));
  if (input.shuffle) cards = shuffle(cards, rng);
  if (input.limit > 0) cards = cards.slice(0, input.limit);
  return cards.map((c) => ({
    cardId: c.id,
    deckId: c.deckId,
    dir: input.direction === 'both' ? (rng() < 0.5 ? 'forward' : 'reverse') : input.direction,
    isNew: false,
  }));
}

/** Puts an item back into the queue `gap` places ahead (or at the end if the queue is shorter). */
export function reinsert(queue: QueueItem[], item: QueueItem, gap: number): QueueItem[] {
  const at = Math.min(gap, queue.length);
  return [...queue.slice(0, at), item, ...queue.slice(at)];
}
