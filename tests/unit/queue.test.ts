import { describe, expect, it } from 'vitest';
import { buildPracticeQueue, buildReviewQueue, reinsert } from '../../src/study/queue';
import { srsKey, type Card, type SrsRecord } from '../../src/db/schema';

const card = (id: string, deckId: string, order: number, suspended: 0 | 1 = 0): Card => ({
  id,
  deckId,
  front: id,
  order,
  suspended,
  createdAt: 0,
  updatedAt: 0,
});
const rec = (cardId: string, dir: 'forward' | 'reverse', due: number): SrsRecord => ({
  key: srsKey(cardId, dir),
  cardId,
  deckId: 'd1',
  dir,
  due,
  stability: 1,
  difficulty: 5,
  elapsed_days: 0,
  scheduled_days: 1,
  learning_steps: 0,
  reps: 1,
  lapses: 0,
  state: 2,
});
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const cards = [card('a', 'd1', 0), card('b', 'd1', 1), card('c', 'd2', 0), card('s', 'd1', 2, 1)];
const base = {
  cards,
  deckOrder: ['d1', 'd2'],
  dirs: ['forward' as const],
  dueBy: 1000,
  newRemaining: 20,
  reviewRemaining: 200,
  shuffle: false,
  newOrder: 'deck' as const,
  limit: 0,
};

describe('buildReviewQueue', () => {
  it('puts due cards first, then new cards in deck order, skipping suspended', () => {
    const srs = new Map([[srsKey('b', 'forward'), rec('b', 'forward', 500)]]);
    const q = buildReviewQueue({ ...base, srs });
    expect(q.map((i) => [i.cardId, i.isNew])).toEqual([
      ['b', false],
      ['a', true],
      ['c', true],
    ]);
  });

  it('leaves out cards not yet due', () => {
    const srs = new Map([[srsKey('b', 'forward'), rec('b', 'forward', 5000)]]);
    expect(buildReviewQueue({ ...base, srs }).map((i) => i.cardId)).toEqual(['a', 'c']);
  });

  it('respects new and review limits and the session limit', () => {
    const srs = new Map([[srsKey('b', 'forward'), rec('b', 'forward', 1)]]);
    expect(buildReviewQueue({ ...base, srs, newRemaining: 1 }).map((i) => i.cardId)).toEqual(['b', 'a']);
    expect(buildReviewQueue({ ...base, srs, reviewRemaining: 0 }).map((i) => i.cardId)).toEqual(['a', 'c']);
    expect(buildReviewQueue({ ...base, srs, limit: 2 }).map((i) => i.cardId)).toEqual(['b', 'a']);
  });

  it('introduces only one direction of a new card per session', () => {
    const q = buildReviewQueue({ ...base, srs: new Map(), dirs: ['forward', 'reverse'] });
    expect(q.map((i) => `${i.cardId}:${i.dir}`)).toEqual(['a:forward', 'b:forward', 'c:forward']);
    const srs = new Map([[srsKey('a', 'forward'), rec('a', 'forward', 5000)]]);
    const q2 = buildReviewQueue({ ...base, srs, dirs: ['forward', 'reverse'] });
    expect(q2.map((i) => `${i.cardId}:${i.dir}`)).toEqual(['a:reverse', 'b:forward', 'c:forward']);
  });

  it('shuffles when asked, keeping the same cards', () => {
    const q = buildReviewQueue({ ...base, srs: new Map(), shuffle: true, rng: seeded(7) });
    expect(q.map((i) => i.cardId).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('buildPracticeQueue', () => {
  it('includes every active card of the chosen decks', () => {
    const q = buildPracticeQueue({ cards, deckOrder: ['d1', 'd2'], direction: 'forward', shuffle: false, limit: 0 });
    expect(q.map((i) => i.cardId)).toEqual(['a', 'b', 'c']);
  });

  it('can drill only a subset and limit the session', () => {
    const q = buildPracticeQueue({
      cards,
      deckOrder: ['d1'],
      direction: 'reverse',
      shuffle: false,
      limit: 1,
      only: new Set(['b', 'c']),
    });
    expect(q.map((i) => `${i.cardId}:${i.dir}`)).toEqual(['b:reverse']);
  });

  it('picks a direction per card for "both"', () => {
    const q = buildPracticeQueue({ cards, deckOrder: ['d1', 'd2'], direction: 'both', shuffle: true, limit: 0, rng: seeded(3) });
    expect(q).toHaveLength(3);
    for (const i of q) expect(['forward', 'reverse']).toContain(i.dir);
  });
});

describe('reinsert', () => {
  it('puts the item a few places ahead, or at the end', () => {
    const q = ['a', 'b', 'c', 'd'].map((cardId) => ({ cardId, deckId: 'd', dir: 'forward' as const, isNew: false }));
    const x = { cardId: 'x', deckId: 'd', dir: 'forward' as const, isNew: false };
    expect(reinsert(q, x, 2).map((i) => i.cardId)).toEqual(['a', 'b', 'x', 'c', 'd']);
    expect(reinsert(q.slice(0, 1), x, 3).map((i) => i.cardId)).toEqual(['a', 'x']);
  });
});
