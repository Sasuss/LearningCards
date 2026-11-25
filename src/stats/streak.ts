import { addDays, dayKey } from './dayKey';

export function dailyCounts(reviews: { at: number }[], dayStartHour: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of reviews) {
    const k = dayKey(r.at, dayStartHour);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return counts;
}

export interface StreakInfo {
  /** Consecutive days meeting the goal, ending today (or yesterday if today isn't done yet). */
  current: number;
  longest: number;
  todayCount: number;
  goal: number;
  todayDone: boolean;
  /** There is a streak, but it ends yesterday: study today to keep it. */
  atRisk: boolean;
}

export function computeStreak(counts: Map<string, number>, today: string, dailyGoal: number): StreakInfo {
  const goal = Math.max(1, Math.floor(dailyGoal));
  const met = (k: string) => (counts.get(k) ?? 0) >= goal;
  const todayCount = counts.get(today) ?? 0;
  const todayDone = todayCount >= goal;

  let current = 0;
  let day = todayDone ? today : addDays(today, -1);
  while (met(day)) {
    current++;
    day = addDays(day, -1);
  }

  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const k of [...counts.keys()].filter(met).sort()) {
    run = prev !== null && addDays(prev, 1) === k ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = k;
  }

  return { current, longest: Math.max(longest, current), todayCount, goal, todayDone, atRisk: !todayDone && current > 0 };
}
