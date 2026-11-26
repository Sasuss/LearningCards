import { beforeEach, describe, expect, it } from 'vitest';
import { db, srsKey } from '../../src/db/schema';
import { Rating, recordPractice, recordReview, undoAnswer } from '../../src/study/fsrs';

const item = { cardId: 'c1', deckId: 'd1', dir: 'forward' as const };
const key = srsKey(item.cardId, item.dir);

describe('undoing an answer', () => {
  beforeEach(async () => {
    await db.srs.clear();
    await db.reviews.clear();
  });

  it('turns a first review back into a new card', async () => {
    const { reviewId, prev } = await recordReview(item, Rating.Good, 1_000, 500);
    expect(prev).toBeUndefined();
    await undoAnswer(reviewId, { key, prev });
    expect(await db.srs.get(key)).toBeUndefined();
    expect(await db.reviews.count()).toBe(0);
  });

  it('restores the schedule from before the answer', async () => {
    await recordReview(item, Rating.Good, 1_000, 500);
    const before = await db.srs.get(key);
    const { reviewId, prev } = await recordReview(item, Rating.Again, 60_000, 500);
    expect((await db.srs.get(key))!.lapses + (await db.srs.get(key))!.reps).not.toBe(before!.lapses + before!.reps);
    await undoAnswer(reviewId, { key, prev });
    expect(await db.srs.get(key)).toEqual(before);
    expect(await db.reviews.count()).toBe(1);
  });

  it('removes a practice answer without touching the schedule', async () => {
    await recordReview(item, Rating.Good, 1_000, 500);
    const before = await db.srs.get(key);
    const id = await recordPractice(item, false, 2_000, 400);
    await undoAnswer(id);
    expect(await db.srs.get(key)).toEqual(before);
    expect(await db.reviews.count()).toBe(1);
  });
});
