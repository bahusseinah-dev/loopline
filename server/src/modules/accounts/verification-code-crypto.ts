import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { CodeEmailPurpose } from '../../email/code-email.ts';

/** `random` is a parameter only so a test can choose the number. */
export function generateCode(random: (min: number, max: number) => number = randomInt): string {
  // The upper limit itself is never drawn, so the largest code is 999999.
  return String(random(0, 1_000_000)).padStart(6, '0');
}

type HashInput = { secret: string; codeId: string; purpose: CodeEmailPurpose; code: string };

/**
 * There are only a million codes, so a plain hash could be reversed by trying them all. An HMAC
 * also needs the secret, which is not in the database. The row's id is part of the input, so the
 * same code never gives the same hash twice and a hash is useless in another row.
 */
export function hashCode({ secret, codeId, purpose, code }: HashInput): string {
  return createHmac('sha256', secret).update(`${codeId}:${purpose}:${code}`).digest('hex');
}

export function codeMatches(storedHash: string, input: HashInput): boolean {
  const stored = Buffer.from(storedHash, 'hex');
  const given = Buffer.from(hashCode(input), 'hex');
  // Takes the same time wherever the first difference is, unlike ===. It throws when the lengths
  // differ, so that is checked first.
  return stored.length === given.length && timingSafeEqual(stored, given);
}
