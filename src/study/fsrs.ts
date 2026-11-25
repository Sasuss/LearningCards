import { createEmptyCard, fsrs, Rating, State, type Card as FsrsCard, type Grade } from 'ts-fsrs';
import { db, srsKey, type Direction, type SrsRecord } from '../db/schema';

export { Rating, State };
export type { Grade };

export const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: true, maximum_interval: 36500 });

export const GRADES: Grade[] = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy];

export function toFsrsCard(rec: SrsRecord | undefined, now: number): FsrsCard {
  if (!rec) return createEmptyCard(new Date(now));
  return {
    due: new Date(rec.due),
    stability: rec.stability,
    difficulty: rec.difficulty,
    elapsed_days: rec.elapsed_days,
    scheduled_days: rec.scheduled_days,
    learning_steps: rec.learning_steps,
    reps: rec.reps,
    lapses: rec.lapses,
    state: rec.state as State,
    last_review: rec.last_review ? new Date(rec.last_review) : undefined,
  };
}

export function fromFsrsCard(card: FsrsCard, base: Pick<SrsRecord, 'cardId' | 'deckId' | 'dir'>): SrsRecord {
  return {
    key: srsKey(base.cardId, base.dir),
    cardId: base.cardId,
    deckId: base.deckId,
    dir: base.dir,
    due: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review?.getTime(),
  };
}

/** Due time (epoch ms) for each grade, for the interval labels on the rating buttons. */
export function previewDue(rec: SrsRecord | undefined, now: number): Record<Grade, number> {
  const preview = scheduler.repeat(toFsrsCard(rec, now), new Date(now));
  return {
    [Rating.Again]: preview[Rating.Again].card.due.getTime(),
    [Rating.Hard]: preview[Rating.Hard].card.due.getTime(),
    [Rating.Good]: preview[Rating.Good].card.due.getTime(),
    [Rating.Easy]: preview[Rating.Easy].card.due.getTime(),
  } as Record<Grade, number>;
}

export interface IntervalParts {
  value: number;
  unit: 'min' | 'hour' | 'day' | 'month' | 'year';
}

export function intervalParts(ms: number): IntervalParts {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return { value: min, unit: 'min' };
  const hours = Math.round(min / 60);
  if (hours < 24) return { value: hours, unit: 'hour' };
  const days = Math.round(hours / 24);
  if (days < 30) return { value: days, unit: 'day' };
  const months = Math.round((days / 30.44) * 10) / 10;
  if (months < 12) return { value: months < 10 ? months : Math.round(months), unit: 'month' };
  return { value: Math.round((days / 365.25) * 10) / 10, unit: 'year' };
}

/** Cards answered "Again" (or still in learning steps) within this window come back in the same session. */
export const LEARN_AHEAD_MS = 20 * 60_000;

export interface ReviewOutcome {
  next: SrsRecord;
  isNew: boolean;
}

/** Applies a rating: updates the schedule and logs the review in one transaction. */
export async function recordReview(
  item: { cardId: string; deckId: string; dir: Direction },
  grade: Grade,
  now: number,
  ms: number,
  session?: string,
): Promise<ReviewOutcome> {
  return db.transaction('rw', db.srs, db.reviews, async () => {
    const prev = await db.srs.get(srsKey(item.cardId, item.dir));
    const { card } = scheduler.next(toFsrsCard(prev, now), new Date(now), grade);
    const next = fromFsrsCard(card, item);
    await db.srs.put(next);
    await db.reviews.add({
      cardId: item.cardId,
      deckId: item.deckId,
      dir: item.dir,
      mode: 'review',
      rating: grade,
      correct: grade !== Rating.Again,
      isNew: !prev,
      at: now,
      ms,
      session,
    });
    return { next, isNew: !prev };
  });
}

export async function recordPractice(
  item: { cardId: string; deckId: string; dir: Direction },
  knew: boolean,
  now: number,
  ms: number,
  session?: string,
): Promise<void> {
  await db.reviews.add({
    cardId: item.cardId,
    deckId: item.deckId,
    dir: item.dir,
    mode: 'practice',
    rating: knew ? Rating.Good : Rating.Again,
    correct: knew,
    isNew: false,
    at: now,
    ms,
    session,
  });
}

export type CardStage = 'new' | 'learning' | 'young' | 'mature';

/** Mature = interval of 21+ days, like Anki. */
export function stageOf(rec: SrsRecord | undefined): CardStage {
  if (!rec || rec.state === State.New) return 'new';
  if (rec.state === State.Learning || rec.state === State.Relearning) return 'learning';
  return rec.scheduled_days >= 21 ? 'mature' : 'young';
}
