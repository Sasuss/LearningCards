import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Card, type Deck, type SrsRecord } from '../db/schema';
import { useSettings } from '../db/settings';
import { naturalCompare } from '../import/deriveTitle';
import { addDays, dayKey, dayStart } from '../stats/dayKey';
import { computeStreak, dailyCounts, type StreakInfo } from '../stats/streak';
import { cardPerformance, type CardPerformance } from '../stats/problems';

export interface DeckCounts {
  total: number;
  due: number;
  fresh: number;
  suspended: number;
}

export interface DeckWithCounts extends Deck {
  counts: DeckCounts;
}

export interface DeckGroup {
  name: string | null;
  decks: DeckWithCounts[];
}

/** End of the current study day (cards due before it count as due today). */
export function endOfStudyDay(now: number, dayStartHour: number): number {
  return dayStart(addDays(dayKey(now, dayStartHour), 1), dayStartHour);
}

export function countDecks(decks: Deck[], cards: Card[], srs: SrsRecord[], dueBy: number): DeckWithCounts[] {
  const counts = new Map<string, DeckCounts>(decks.map((d) => [d.id, { total: 0, due: 0, fresh: 0, suspended: 0 }]));
  const active = new Map<string, Card>();
  for (const c of cards) {
    const k = counts.get(c.deckId);
    if (!k) continue;
    if (c.suspended) k.suspended++;
    else {
      k.total++;
      active.set(c.id, c);
    }
  }
  const studied = new Set<string>();
  for (const r of srs) {
    if (!active.has(r.cardId)) continue;
    studied.add(r.cardId);
    if (r.due <= dueBy) counts.get(r.deckId)!.due++;
  }
  for (const c of active.values()) if (!studied.has(c.id)) counts.get(c.deckId)!.fresh++;
  return decks.map((d) => ({ ...d, counts: counts.get(d.id)! }));
}

export function groupDecks(decks: DeckWithCounts[]): DeckGroup[] {
  const groups = new Map<string | null, DeckWithCounts[]>();
  const sorted = [...decks].sort((a, b) => naturalCompare(a.name, b.name));
  for (const d of sorted) {
    const key = d.group ?? null;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  return [...groups.entries()]
    .map(([name, decks]) => ({ name, decks }))
    .sort((a, b) => (a.name === null ? 1 : b.name === null ? -1 : naturalCompare(a.name, b.name)));
}

/** All decks with due/new/total counts, sorted and grouped. `undefined` while loading. */
export function useLibrary(): { decks: DeckWithCounts[]; groups: DeckGroup[] } | undefined {
  const settings = useSettings();
  return useLiveQuery(async () => {
    const [decks, cards, srs] = await Promise.all([db.decks.toArray(), db.cards.toArray(), db.srs.toArray()]);
    const withCounts = countDecks(decks, cards, srs, endOfStudyDay(Date.now(), settings.dayStartHour));
    return { decks: withCounts, groups: groupDecks(withCounts) };
  }, [settings.dayStartHour]);
}

export interface Progress extends StreakInfo {
  today: string;
  counts: Map<string, number>;
  totalReviews: number;
}

/** Streak and today's progress from the review log. */
export function useProgress(): Progress | undefined {
  const settings = useSettings();
  return useLiveQuery(async () => {
    const ats = (await db.reviews.orderBy('at').keys()) as number[];
    const counts = dailyCounts(
      ats.map((at) => ({ at })),
      settings.dayStartHour,
    );
    const today = dayKey(Date.now(), settings.dayStartHour);
    return { ...computeStreak(counts, today, settings.dailyGoal), today, counts, totalReviews: ats.length };
  }, [settings.dayStartHour, settings.dailyGoal]);
}

/** Answer history per card (only cards that still exist). `undefined` while loading. */
export function useCardPerformance(): Map<string, CardPerformance> | undefined {
  return useLiveQuery(async () => {
    const [reviews, cardIds] = await Promise.all([db.reviews.toArray(), db.cards.toCollection().primaryKeys()]);
    const existing = new Set(cardIds as string[]);
    return cardPerformance(reviews.filter((r) => existing.has(r.cardId)));
  }, []);
}
