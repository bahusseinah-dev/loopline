const DAY_MS = 24 * 60 * 60 * 1_000;

/** The number of the day in the reader's own time zone. Each one is one more than the day before. */
function dayNumber(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

/**
 * Days on the calendar and not blocks of 24 hours: 0 is today and 1 is tomorrow, at any hour.
 * Negative for the past. Everybody who sees an invitation counts with this (D180).
 */
export function calendarDaysUntil(date: string, now: number): number {
  return dayNumber(Date.parse(date)) - dayNumber(now);
}

/**
 * For an invitation that the server says is still open. Never negative: the clock of this computer
 * can be wrong, or the page stayed open since yesterday.
 */
export function daysLeft(expiresAt: string, now: number): number {
  return Math.max(0, calendarDaysUntil(expiresAt, now));
}

/** For one that the server says is expired. */
export function daysSince(expiredAt: string, now: number): number {
  return Math.max(0, -calendarDaysUntil(expiredAt, now));
}
