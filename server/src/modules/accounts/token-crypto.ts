import { createHash, randomBytes } from 'node:crypto';

/** A secret for a cookie: 32 random bytes, written with characters that a cookie allows. */
export function createToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * What the database stores, so a leaked table does not open anything. A plain hash is enough
 * here, unlike for the 6-digit codes: 32 random bytes cannot be found by trying.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
