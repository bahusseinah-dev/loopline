import type { Db, Tx } from '../../db/client.ts';
import { AppError } from '../../errors.ts';
import {
  deleteTrustedDevices,
  findSessionUser,
  insertSession,
  insertTrustedDevice,
  revokeSession,
  revokeUserSessions,
  type SignedInUser,
} from './session-repository.ts';
import { createToken, hashToken } from './token-crypto.ts';

/** 30 days, fixed: using the site does not make a session longer (D139). */
export const SESSION_VALID_MS = 30 * 24 * 60 * 60_000;

/** A device that was not used for a year is a new one again (D144). */
export const DEVICE_VALID_MS = 365 * 24 * 60 * 60_000;

export type { SignedInUser };

export type SessionService = {
  /**
   * Returns the token for the browser's cookie. Runs inside the use case's transaction. The new
   * token replaces `oldToken`, the one in this browser's cookie now, so that session is closed,
   * whoever it belongs to: nobody could sign out of it any more (D144).
   */
  createSession: (tx: Tx, userId: string, oldToken?: string) => Promise<string>;
  /** Remembers this browser, so that signing in here needs no code. Returns its token. */
  trustDevice: (tx: Tx, userId: string) => Promise<string>;
  /**
   * Signs this user out of every browser and forgets all their known devices (D153). Call it with
   * the user's row locked, or a sign-in at the same moment could add one that this does not see.
   */
  endEverywhere: (tx: Tx, userId: string) => Promise<void>;
  /** Closes this session only (UC07). Does nothing when it is unknown or already over. */
  endSession: (token: string) => Promise<void>;
  /** Throws UNAUTHENTICATED when the token opens no session. */
  requireSessionUser: (token: string) => Promise<SignedInUser>;
};

export function createSessionService(options: {
  db: Db;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): SessionService {
  const { db, now: clock = () => new Date() } = options;

  return {
    createSession: async (tx, userId, oldToken) => {
      const token = createToken();
      const now = clock();
      if (oldToken !== undefined) await revokeSession(tx, hashToken(oldToken), now);
      await insertSession(tx, {
        userId,
        tokenHash: hashToken(token),
        createdAt: now,
        expiresAt: new Date(now.getTime() + SESSION_VALID_MS),
      });
      return token;
    },

    trustDevice: async (tx, userId) => {
      const token = createToken();
      const now = clock();
      await insertTrustedDevice(tx, {
        userId,
        tokenHash: hashToken(token),
        createdAt: now,
        lastUsedAt: now,
      });
      return token;
    },

    endEverywhere: async (tx, userId) => {
      await revokeUserSessions(tx, userId, clock());
      await deleteTrustedDevices(tx, userId);
    },

    endSession: async (token) => {
      await db.transaction((tx) => revokeSession(tx, hashToken(token), clock()));
    },

    requireSessionUser: async (token) => {
      const user = await findSessionUser(db, hashToken(token), clock());
      if (user === undefined) throw new AppError('UNAUTHENTICATED');
      return user;
    },
  };
}
