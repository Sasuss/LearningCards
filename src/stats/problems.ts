/**
 * "Often missed" cards: cards whose recent answers are mostly wrong, in either mode
 * (Again in Review, "Missed it" in Practice). Only the last RECENT answers count, so a
 * card drops off the list once you start getting it right. Skipped cards aren't answers.
 */

export const RECENT = 8;
export const MIN_ANSWERS = 3;
export const MISS_RATE = 0.5;

export interface CardPerformance {
  cardId: string;
  /** All answers ever. */
  answers: number;
  misses: number;
  /** Answers among the last RECENT. */
  recentAnswers: number;
  recentMisses: number;
  /** recentMisses / recentAnswers */
  missRate: number;
  lastAt: number;
  problem: boolean;
}

export function isProblem(recentAnswers: number, recentMisses: number): boolean {
  return recentAnswers >= MIN_ANSWERS && recentMisses / recentAnswers >= MISS_RATE;
}

export function cardPerformance(reviews: { cardId: string; correct: boolean; at: number }[]): Map<string, CardPerformance> {
  const byCard = new Map<string, { at: number; correct: boolean }[]>();
  for (const r of reviews) {
    const list = byCard.get(r.cardId);
    if (list) list.push(r);
    else byCard.set(r.cardId, [r]);
  }
  const out = new Map<string, CardPerformance>();
  for (const [cardId, list] of byCard) {
    list.sort((a, b) => a.at - b.at);
    const recent = list.slice(-RECENT);
    const recentMisses = recent.filter((r) => !r.correct).length;
    out.set(cardId, {
      cardId,
      answers: list.length,
      misses: list.filter((r) => !r.correct).length,
      recentAnswers: recent.length,
      recentMisses,
      missRate: recent.length ? recentMisses / recent.length : 0,
      lastAt: list[list.length - 1].at,
      problem: isProblem(recent.length, recentMisses),
    });
  }
  return out;
}

/** Often-missed cards, worst first. */
export function problemList(perf: Map<string, CardPerformance>): CardPerformance[] {
  return [...perf.values()]
    .filter((p) => p.problem)
    .sort((a, b) => b.missRate - a.missRate || b.recentMisses - a.recentMisses || b.lastAt - a.lastAt);
}
