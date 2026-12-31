const DAY_MS = 24 * 60 * 60 * 1_000;

/** Whole days until then, never one too many. 0 for less than a day. */
export function daysLeft(expiresAt: string, now: number): number {
  return Math.max(0, Math.floor((Date.parse(expiresAt) - now) / DAY_MS));
}
