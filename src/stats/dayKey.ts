/**
 * Study days are local calendar days that start at `dayStartHour` (default 4:00),
 * so a session at 1 a.m. still counts for the evening before. All arithmetic is
 * done on local calendar dates, which keeps it correct across DST changes.
 */

const pad = (n: number) => String(n).padStart(2, '0');

function formatLocal(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local noon of the given day key (noon is safe from DST edge cases). */
export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function dayKey(ts: number, dayStartHour = 4): string {
  const d = new Date(ts);
  if (d.getHours() < dayStartHour) d.setDate(d.getDate() - 1);
  return formatLocal(d);
}

export function addDays(key: string, n: number): string {
  const d = parseDayKey(key);
  d.setDate(d.getDate() + n);
  return formatLocal(d);
}

/** Epoch ms at which the given study day starts. */
export function dayStart(key: string, dayStartHour = 4): number {
  const d = parseDayKey(key);
  d.setHours(dayStartHour, 0, 0, 0);
  return d.getTime();
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDayKey(b).getTime() - parseDayKey(a).getTime()) / 86_400_000);
}

/** Monday-based weekday 0..6 of a day key. */
export function weekdayMon(key: string): number {
  return (parseDayKey(key).getDay() + 6) % 7;
}
