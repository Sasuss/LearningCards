import { db, type Card, type Deck, type SrsRecord } from '../db/schema';
import type { Settings, StudyConfig } from '../db/settings';
import { naturalCompare } from '../import/deriveTitle';
import { dayKey, dayStart } from '../stats/dayKey';
import { endOfStudyDay } from '../hooks/data';
import { buildPracticeQueue, buildReviewQueue, directionsFor, type QueueItem } from './queue';
import { cardPerformance } from '../stats/problems';

export interface SessionData {
  queue: QueueItem[];
  cards: Map<string, Card>;
  srs: Map<string, SrsRecord>;
  /** Earliest upcoming due time among the chosen decks (for the "all caught up" screen). */
  nextDue: number | null;
}

/** Deck ids in library order (group, then name). */
export function orderDecks(decks: Deck[]): string[] {
  return [...decks]
    .sort((a, b) => naturalCompare(a.group ?? '￿', b.group ?? '￿') || naturalCompare(a.name, b.name))
    .map((d) => d.id);
}

/** Ids of active cards in these decks. */
export async function activeCardIds(deckIds: string[]): Promise<string[]> {
  return (await db.cards.where('deckId').anyOf(deckIds).filter((c) => !c.suspended).primaryKeys()) as string[];
}

/** Of these cards, those answered wrong at least once in the most recent study session. */
export async function missedInLastSession(cardIds: string[]): Promise<Set<string>> {
  const reviews = await db.reviews.where('cardId').anyOf(cardIds).filter((r) => !!r.session).toArray();
  if (reviews.length === 0) return new Set();
  const last = reviews.reduce((a, b) => (a.at >= b.at ? a : b)).session;
  return new Set(reviews.filter((r) => r.session === last && !r.correct).map((r) => r.cardId));
}

/** Of these cards, those that are often missed. */
export async function problemCardIds(cardIds: string[]): Promise<Set<string>> {
  const reviews = await db.reviews.where('cardId').anyOf(cardIds).toArray();
  return new Set([...cardPerformance(reviews).values()].filter((p) => p.problem).map((p) => p.cardId));
}

/** How many new cards / reviews are still allowed today (review mode). */
export async function remainingToday(settings: Settings, now = Date.now()) {
  const start = dayStart(dayKey(now, settings.dayStartHour), settings.dayStartHour);
  const today = await db.reviews.where('at').aboveOrEqual(start).filter((r) => r.mode === 'review').toArray();
  // Count each card/direction once: a card failed and re-learned today is still one card.
  const fresh = new Set(today.filter((r) => r.isNew).map((r) => `${r.cardId}|${r.dir}`)).size;
  const reviewed = new Set(today.filter((r) => !r.isNew).map((r) => `${r.cardId}|${r.dir}`)).size;
  return {
    newRemaining: Math.max(0, settings.newPerDay - fresh),
    reviewRemaining: Math.max(0, settings.maxReviewsPerDay - reviewed),
  };
}

export async function loadSession(config: StudyConfig, settings: Settings): Promise<SessionData> {
  const decks = (await db.decks.bulkGet(config.deckIds)).filter((d): d is Deck => !!d);
  const deckIds = decks.map((d) => d.id);
  const deckOrder = orderDecks(decks);
  const cardList = await db.cards.where('deckId').anyOf(deckIds).toArray();
  const srsList = await db.srs.where('deckId').anyOf(deckIds).toArray();
  const cards = new Map(cardList.map((c) => [c.id, c]));
  const srs = new Map(srsList.map((r) => [r.key, r]));
  const now = Date.now();

  let queue: QueueItem[];
  if (config.mode === 'practice') {
    const only =
      config.subset === 'missed'
        ? await missedInLastSession(cardList.map((c) => c.id))
        : config.subset === 'problem'
          ? await problemCardIds(cardList.map((c) => c.id))
          : undefined;
    queue = buildPracticeQueue({
      cards: cardList,
      deckOrder,
      direction: config.direction,
      shuffle: config.shuffle,
      limit: config.limit,
      only,
    });
  } else {
    const { newRemaining, reviewRemaining } = await remainingToday(settings, now);
    queue = buildReviewQueue({
      cards: cardList,
      deckOrder,
      srs,
      dirs: directionsFor(config.direction),
      dueBy: endOfStudyDay(now, settings.dayStartHour),
      newRemaining,
      reviewRemaining,
      shuffle: config.shuffle,
      newOrder: settings.newCardOrder,
      limit: config.limit,
    });
  }

  const active = new Set(cardList.filter((c) => !c.suspended).map((c) => c.id));
  const upcoming = srsList.filter((r) => active.has(r.cardId) && r.due > now).map((r) => r.due);
  return { queue, cards, srs, nextDue: upcoming.length ? Math.min(...upcoming) : null };
}
