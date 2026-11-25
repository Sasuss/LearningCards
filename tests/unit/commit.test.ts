import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/schema';
import { wipeAllData } from '../../src/db/repo';
import { buildPlan } from '../../src/import/plan';
import { commitImport } from '../../src/import/commit';
import type { ImportItem, ScannedSource } from '../../src/import/types';
import { recordReview, Rating } from '../../src/study/fsrs';

const item = (path: string, content = path): ImportItem => ({
  path,
  size: content.length,
  getBlob: async () => new Blob([content], { type: 'video/mp4' }),
});
const scan = (paths: string[], content?: string): ScannedSource => ({
  source: 'zip',
  name: 'Signs',
  items: paths.map((p) => item(p, content ?? p)),
  skipped: [],
});
const opts = { splitByFolder: true, stripNumbers: false };

beforeEach(async () => {
  await wipeAllData();
});

describe('commitImport', () => {
  it('creates a deck per subfolder with cards and media', async () => {
    const plan = buildPlan(scan(['Ch1/gold.mp4', 'Ch1/silver.mp4', 'Ch2/red.mp4']), opts);
    const res = await commitImport(plan, { mode: 'new' }, 'replace');
    expect(res.added).toBe(3);
    expect(res.deckIds).toHaveLength(2);
    const decks = await db.decks.orderBy('name').toArray();
    expect(decks.map((d) => [d.name, d.group])).toEqual([
      ['Ch1', 'Signs'],
      ['Ch2', 'Signs'],
    ]);
    const cards = await db.cards.where('deckId').equals(decks[0].id).sortBy('order');
    expect(cards.map((c) => [c.front, c.mediaKind, c.order])).toEqual([
      ['gold', 'video', 0],
      ['silver', 'video', 1],
    ]);
    expect(await db.media.count()).toBe(3);
  });

  it('merges into an existing deck, replacing media but keeping progress', async () => {
    const first = await commitImport(buildPlan(scan(['gold.mp4', 'silver.mp4'], 'old'), opts), { mode: 'new' }, 'replace');
    const deckId = first.deckIds[0];
    const gold = (await db.cards.where('deckId').equals(deckId).toArray()).find((c) => c.front === 'gold')!;
    await recordReview({ cardId: gold.id, deckId, dir: 'forward' }, Rating.Good, Date.now(), 1000);
    const oldMediaId = gold.mediaId;

    const res = await commitImport(
      buildPlan(scan(['Gold.mp4', 'bronze.mp4'], 'new!'), opts),
      { mode: 'merge', deckId },
      'replace',
    );
    expect(res).toMatchObject({ added: 1, updated: 1, skipped: 0 });
    const after = await db.cards.get(gold.id);
    expect(after!.mediaId).not.toBe(oldMediaId);
    expect(await db.media.get(oldMediaId!)).toBeUndefined();
    expect(await db.srs.where('cardId').equals(gold.id).count()).toBe(1);
    const titles = (await db.cards.where('deckId').equals(deckId).sortBy('order')).map((c) => c.front);
    expect(titles).toEqual(['gold', 'silver', 'bronze']);
  });

  it('can skip cards that already exist', async () => {
    const first = await commitImport(buildPlan(scan(['gold.mp4']), opts), { mode: 'new' }, 'replace');
    const res = await commitImport(
      buildPlan(scan(['gold.mp4', 'red.mp4']), opts),
      { mode: 'merge', deckId: first.deckIds[0] },
      'skip',
    );
    expect(res).toMatchObject({ added: 1, updated: 0, skipped: 1 });
  });

  it('reports files that fail to read and keeps going', async () => {
    const s = scan(['gold.mp4', 'bad.mp4']);
    s.items[1].getBlob = async () => {
      throw new Error('corrupt');
    };
    const res = await commitImport(buildPlan(s, opts), { mode: 'new' }, 'replace');
    expect(res.added).toBe(1);
    expect(res.failed).toEqual([{ title: 'bad', error: 'corrupt' }]);
  });
});
