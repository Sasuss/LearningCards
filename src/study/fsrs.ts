import { createEmptyCard, fsrs, Rating, State, type Card as FsrsCard, type Grade } from 'ts-fsrs';
import { db, srsKey, type Direction, type SrsRecord } from '../db/schema';

export { Rating, State };
export type { Grade };

export const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: true, maximum_interval: 36500 });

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

/** Cards answered wrong (or still in learning steps) within this window come back in the same session. */
export const LEARN_AHEAD_MS = 20 * 60_000;

export interface ReviewOutcome {
  next: SrsRecord;
  /** The schedule before this answer (undefined for a new card), so the answer can be undone. */
  prev?: SrsRecord;
  isNew: boolean;
  reviewId: number;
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
    const reviewId = await db.reviews.add({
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
    return { next, prev, isNew: !prev, reviewId: reviewId as number };
  });
}

export async function recordPractice(
  item: { cardId: string; deckId: string; dir: Direction },
  knew: boolean,
  now: number,
  ms: number,
  session?: string,
): Promise<number> {
  const id = await db.reviews.add({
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
  return id as number; // auto-increment key, always set after add
}

/** Takes an answer back: removes its review and, for Review mode, restores the earlier schedule. */
export async function undoAnswer(reviewId: number, schedule?: { key: string; prev?: SrsRecord }): Promise<void> {
  await db.transaction('rw', db.srs, db.reviews, async () => {
    await db.reviews.delete(reviewId);
    if (!schedule) return;
    if (schedule.prev) await db.srs.put(schedule.prev);
    else await db.srs.delete(schedule.key);
  });
}

export type CardStage = 'new' | 'learning' | 'young' | 'mature';

/** Mature = interval of 21+ days, like Anki. */
export function stageOf(rec: SrsRecord | undefined): CardStage {
  if (!rec || rec.state === State.New) return 'new';
  if (rec.state === State.Learning || rec.state === State.Relearning) return 'learning';
  return rec.scheduled_days >= 21 ? 'mature' : 'young';
}
