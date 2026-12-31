import { afterEach, describe, expect, it, vi } from 'vitest';
import { calendarDaysUntil, daysLeft, daysSince } from './calendar-days.ts';

const inZone = (zone: string) => vi.stubEnv('TZ', zone);
const at = (time: string) => Date.parse(time);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('days on the calendar', () => {
  it('a new invitation has 7 days, at any hour, and its last day is 0', () => {
    inZone('Asia/Damascus');
    for (const time of ['00:00:01', '12:00:00', '23:59:59']) {
      const now = at(`2027-01-01T${time}+03:00`);
      const expiresAt = new Date(now + 7 * 24 * 60 * 60 * 1_000).toISOString();
      expect(daysLeft(expiresAt, now)).toBe(7);
      expect(daysLeft(expiresAt, at('2027-01-07T12:00:00+03:00'))).toBe(1);
      expect(daysLeft(expiresAt, at('2027-01-08T00:00:00+03:00'))).toBe(0);
    }
  });

  it('two minutes can be another day, and 23 hours the same one', () => {
    inZone('Asia/Damascus');
    expect(calendarDaysUntil('2027-01-02T00:01:00+03:00', at('2027-01-01T23:59:00+03:00'))).toBe(1);
    expect(calendarDaysUntil('2027-01-01T23:30:00+03:00', at('2027-01-01T00:30:00+03:00'))).toBe(0);
  });

  it('in the time zone of the reader', () => {
    const [expiresAt, now] = ['2027-01-02T22:00:00Z', at('2027-01-01T12:00:00Z')];
    inZone('UTC');
    expect(daysLeft(expiresAt, now)).toBe(1);
    // There it is after midnight.
    inZone('Asia/Damascus');
    expect(daysLeft(expiresAt, now)).toBe(2);
  });

  it('a day of 23 or 25 hours is one day', () => {
    inZone('Europe/Berlin');
    expect(calendarDaysUntil('2027-03-29T00:00:00+02:00', at('2027-03-28T00:00:00+01:00'))).toBe(1);
    expect(calendarDaysUntil('2027-11-01T00:00:00+01:00', at('2027-10-31T00:00:00+02:00'))).toBe(1);
  });

  it('the past, and a clock that is wrong', () => {
    inZone('UTC');
    const now = at('2027-01-10T12:00:00Z');
    expect(daysSince('2027-01-10T11:00:00Z', now)).toBe(0);
    expect(daysSince('2027-01-09T23:00:00Z', now)).toBe(1);
    expect(daysSince('2027-01-08T01:00:00Z', now)).toBe(2);
    // The server decides what is open and what is expired. The number never contradicts it.
    expect(daysLeft('2027-01-08T01:00:00Z', now)).toBe(0);
    expect(daysSince('2027-01-12T01:00:00Z', now)).toBe(0);
  });
});
