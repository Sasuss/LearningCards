import { describe, expect, it } from 'vitest';
import { addDays, dayKey, dayStart, daysBetween } from '../../src/stats/dayKey';
import { computeStreak, dailyCounts } from '../../src/stats/streak';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('dayKey', () => {
  it('counts late-night study for the previous day', () => {
    expect(dayKey(at(2026, 3, 10, 23, 30), 4)).toBe('2026-03-10');
    expect(dayKey(at(2026, 3, 11, 1, 0), 4)).toBe('2026-03-10');
    expect(dayKey(at(2026, 3, 11, 4, 0), 4)).toBe('2026-03-11');
    expect(dayKey(at(2026, 3, 11, 1, 0), 0)).toBe('2026-03-11');
  });

  it('handles month/year boundaries and DST weeks', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    // European DST changes on the last Sunday of March / October.
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(dayKey(dayStart('2026-03-29', 4), 4)).toBe('2026-03-29');
  });
});

describe('computeStreak', () => {
  const counts = (entries: [string, number][]) => new Map(entries);

  it('counts consecutive days meeting the goal', () => {
    const c = counts([['2026-05-01', 10], ['2026-05-02', 12], ['2026-05-03', 10]]);
    const s = computeStreak(c, '2026-05-03', 10);
    expect(s.current).toBe(3);
    expect(s.todayDone).toBe(true);
    expect(s.atRisk).toBe(false);
  });

  it('keeps the streak from yesterday alive while today is not done yet', () => {
    const c = counts([['2026-05-01', 10], ['2026-05-02', 10], ['2026-05-03', 4]]);
    const s = computeStreak(c, '2026-05-03', 10);
    expect(s.current).toBe(2);
    expect(s.todayCount).toBe(4);
    expect(s.atRisk).toBe(true);
  });

  it('breaks on a missed day or a day below goal', () => {
    expect(computeStreak(counts([['2026-05-01', 10], ['2026-05-03', 10]]), '2026-05-03', 10).current).toBe(1);
    expect(computeStreak(counts([['2026-05-02', 9], ['2026-05-03', 10]]), '2026-05-03', 10).current).toBe(1);
    expect(computeStreak(counts([['2026-05-01', 10]]), '2026-05-03', 10).current).toBe(0);
  });

  it('tracks the longest streak', () => {
    const c = counts([
      ['2026-01-01', 5],
      ['2026-01-02', 5],
      ['2026-01-03', 5],
      ['2026-01-04', 5],
      ['2026-02-01', 5],
      ['2026-02-02', 5],
    ]);
    const s = computeStreak(c, '2026-02-02', 5);
    expect(s.current).toBe(2);
    expect(s.longest).toBe(4);
  });

  it('builds daily counts with the day start hour', () => {
    const c = dailyCounts([{ at: at(2026, 5, 2, 23) }, { at: at(2026, 5, 3, 2) }, { at: at(2026, 5, 3, 9) }], 4);
    expect(c.get('2026-05-02')).toBe(2);
    expect(c.get('2026-05-03')).toBe(1);
  });
});
