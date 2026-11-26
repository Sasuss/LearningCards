import { describe, expect, it } from 'vitest';
import { buildPlan, commonDirPrefix, defaultPlanOptions, planCardCount } from '../../src/import/plan';
import type { ImportItem, ScannedSource } from '../../src/import/types';
import { isGenericArchiveName } from '../../src/import/sources/zip';

const item = (path: string): ImportItem => ({ path, size: 10, getBlob: async () => new Blob(['x']) });
const scan = (paths: string[], extra: Partial<ScannedSource> = {}): ScannedSource => ({
  source: 'zip',
  name: 'Signs',
  items: paths.map(item),
  skipped: [],
  ...extra,
});

describe('commonDirPrefix', () => {
  it('finds shared wrapper folders', () => {
    expect(commonDirPrefix(['a/b/x.mp4', 'a/b/y.mp4'])).toEqual(['a', 'b']);
    expect(commonDirPrefix(['a/b/x.mp4', 'a/c/y.mp4'])).toEqual(['a']);
    expect(commonDirPrefix(['x.mp4', 'a/y.mp4'])).toEqual([]);
  });
});

describe('buildPlan', () => {
  it('makes one deck named after the source for flat files', () => {
    const plan = buildPlan(scan(['gold.mp4', 'silver.mp4', 'notes.txt']), { splitByFolder: true, stripNumbers: false });
    expect(plan.decks).toHaveLength(1);
    expect(plan.decks[0].name).toBe('Signs');
    expect(plan.decks[0].cards.map((c) => c.title)).toEqual(['gold', 'silver']);
    expect(plan.hasSubfolders).toBe(false);
  });

  it('uses a single wrapper folder as the deck name', () => {
    const plan = buildPlan(scan(['Chapter 1/gold.mp4', 'Chapter 1/silver.mp4']), { splitByFolder: true, stripNumbers: false });
    expect(plan.decks).toHaveLength(1);
    expect(plan.decks[0].name).toBe('Chapter 1');
  });

  it('splits subfolders into decks grouped under the source', () => {
    const s = scan(['ZNAKY/Chapter 2/b.mp4', 'ZNAKY/Chapter 1/a.mp4', 'ZNAKY/Chapter 10/c.mp4', 'ZNAKY/Chapter 1/sub/d.mp4']);
    const opts = defaultPlanOptions(s);
    expect(opts.splitByFolder).toBe(true);
    const plan = buildPlan(s, opts);
    expect(plan.decks.map((d) => d.name)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 10']);
    expect(plan.decks[0].group).toBe('ZNAKY');
    expect(plan.decks[0].cards.map((c) => c.title)).toEqual(['a', 'd']);
  });

  it('can merge subfolders into one deck', () => {
    const plan = buildPlan(scan(['A/x.mp4', 'B/y.mp4']), { splitByFolder: false, stripNumbers: false });
    expect(plan.decks).toHaveLength(1);
    expect(plan.decks[0].name).toBe('Signs');
    expect(planCardCount(plan)).toBe(2);
  });

  it('orders cards naturally and strips numbers when all are numbered', () => {
    const s = scan(['10_ten.mp4', '2_two.mp4', '1_one.mp4']);
    const opts = defaultPlanOptions(s);
    expect(opts.stripNumbers).toBe(true);
    expect(buildPlan(s, opts).decks[0].cards.map((c) => c.title)).toEqual(['one', 'two', 'ten']);
  });

  it('marks duplicate titles and excludes them by default', () => {
    const plan = buildPlan(scan(['gold.mp4', 'Gold.webm']), { splitByFolder: true, stripNumbers: false });
    const [a, b] = plan.decks[0].cards;
    expect(a.duplicate).toBe(false);
    expect(b.duplicate).toBe(true);
    expect(b.include).toBe(false);
  });

  it('applies titles and notes from a deck manifest', () => {
    const plan = buildPlan(
      scan(['Deck/media/0001.mp4'], {
        manifest: {
          format: 'learning-cards-deck',
          version: 1,
          name: 'Barvy',
          cards: [
            { file: 'media/0001.mp4', front: 'zlatá', notes: 'flat hand' },
            { front: 'text only', back: 'answer' },
          ],
        },
      }),
      { splitByFolder: true, stripNumbers: false },
    );
    expect(plan.decks[0].name).toBe('Barvy');
    expect(plan.decks[0].cards.map((c) => [c.title, c.notes ?? c.back])).toEqual([
      ['zlatá', 'flat hand'],
      ['text only', 'answer'],
    ]);
  });
});

describe('OneDrive downloads', () => {
  it('recognises the generic zip names OneDrive gives multi-item downloads', () => {
    expect(isGenericArchiveName('OneDrive_1_11-26-2026')).toBe(true);
    expect(isGenericArchiveName('OneDrive_2_26. 11. 2026')).toBe(true);
    expect(isGenericArchiveName('OneDrive_2026-11-26')).toBe(true);
    expect(isGenericArchiveName('OneDrive')).toBe(true);
    expect(isGenericArchiveName('Lekce 1')).toBe(false);
    expect(isGenericArchiveName('OneDrive znaky')).toBe(false);
  });

  it('does not use a generic name as the group of chapter decks', () => {
    const plan = buildPlan(scan(['Lekce 1/a.mp4', 'Lekce 2/b.mp4'], { name: 'New deck', genericName: true }), {
      splitByFolder: true,
      stripNumbers: false,
    });
    expect(plan.decks.map((d) => [d.name, d.group])).toEqual([
      ['Lekce 1', undefined],
      ['Lekce 2', undefined],
    ]);
  });
});
