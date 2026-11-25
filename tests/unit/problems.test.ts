import { describe, expect, it } from 'vitest';
import { cardPerformance, isProblem, problemList } from '../../src/stats/problems';

const answers = (cardId: string, pattern: string, start = 0) =>
  [...pattern].map((c, i) => ({ cardId, correct: c === '+', at: start + i }));

describe('often-missed cards', () => {
  it('needs at least three answers', () => {
    expect(isProblem(2, 2)).toBe(false);
    expect(isProblem(3, 2)).toBe(true);
    expect(isProblem(4, 1)).toBe(false);
    expect(isProblem(4, 2)).toBe(true);
  });

  it('flags cards that are mostly missed and ranks the worst first', () => {
    const perf = cardPerformance([...answers('a', '--+-'), ...answers('b', '-+-+'), ...answers('c', '++++'), ...answers('d', '--')]);
    expect(perf.get('a')).toMatchObject({ answers: 4, misses: 3, problem: true, missRate: 0.75 });
    expect(perf.get('b')!.problem).toBe(true);
    expect(perf.get('c')!.problem).toBe(false);
    expect(perf.get('d')!.problem).toBe(false);
    expect(problemList(perf).map((p) => p.cardId)).toEqual(['a', 'b']);
  });

  it('only looks at recent answers, so a card recovers once you know it', () => {
    const perf = cardPerformance(answers('a', '------++++++++'));
    expect(perf.get('a')).toMatchObject({ answers: 14, misses: 6, recentAnswers: 8, recentMisses: 0, problem: false });
  });

  it('orders answers by time, not by input order', () => {
    const list = answers('a', '+++---');
    const perf = cardPerformance([...list].reverse());
    expect(perf.get('a')!.lastAt).toBe(5);
    expect(perf.get('a')!.recentMisses).toBe(3);
  });
});
