import type { ChangePasswordRequest } from '@loopline/shared';
import type { Db } from '../../db/client.ts';
import type { EmailService } from '../../email/email-service.ts';
import { renderPasswordChangedEmail } from '../../email/password-changed-email.ts';
import { AppError } from '../../errors.ts';
import { createAttemptCounter } from './attempt-counter.ts';
import { LIMITS, type Limits } from './limits.ts';
import { hashPassword, passwordMatches } from './password-crypto.ts';
import { cancelOtherResetCodes, savePasswordHash } from './password-reset-repository.ts';
import { checkNewPassword } from './password-rules.ts';
import type { SessionService, SignedInUser } from './session-service.ts';
import { deleteSignInAttempts, findPasswordHash, lockUser } from './sign-in-repository.ts';

/** The tokens are for the browser's cookies. Never log them. */
export type ChangedPassword = {
  user: SignedInUser;
  sessionToken: string;
  deviceToken: string;
  /** Sends the "password changed" email. Never throws: the new password already works. */
  tellOwner: () => Promise<void>;
};

export type PasswordChangeService = {
  /**
   * Saves the new password, signs the user out everywhere else, and gives this browser a new
   * session (UC64). Throws VALIDATION, INVALID_CREDENTIALS, also for an account without a
   * password, TOO_MANY_ATTEMPTS after too many wrong ones, even if this one is correct, or
   * UNAUTHENTICATED when this browser was signed out meanwhile.
   */
  changePassword: (
    input: ChangePasswordRequest & { userId: string; sessionToken: string },
  ) => Promise<ChangedPassword>;
};

export function createPasswordChangeService(options: {
  db: Db;
  sessions: SessionService;
  emailService: EmailService;
  limits?: Limits;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): PasswordChangeService {
  const { db, sessions, emailService, limits = LIMITS } = options;
  const { now: clock = () => new Date() } = options;

  // By user and not by session or address: somebody at an open computer could change both.
  const wrongByUser = createAttemptCounter(limits.wrongCurrentPasswordsPerUser, { now: clock });

  /** Returns the hash that the password matched. */
  async function checkCurrentPassword(userId: string, password: string): Promise<string> {
    // As in signing in: taken before the slow check, given back unless the password was wrong.
    const giveBack = wrongByUser.take(userId);
    let wrong = false;
    try {
      const passwordHash = await findPasswordHash(db, userId);
      wrong = !(await passwordMatches(passwordHash, password));
      if (passwordHash === null || wrong) throw new AppError('INVALID_CREDENTIALS');
      return passwordHash;
    } finally {
      if (!wrong) giveBack();
    }
  }

  return {
    changePassword: async ({ userId, sessionToken, currentPassword, password }) => {
      // Both before the current password, so they do not use up a try. Neither tells a stranger
      // anything: they only look at what was typed.
      checkNewPassword(password);
      if (password === currentPassword) {
        throw new AppError('VALIDATION', {
          fields: [{ path: 'password', rule: 'same_as_current' }],
        });
      }
      const checkedHash = await checkCurrentPassword(userId, currentPassword);
      // Before the transaction, because it is slow on purpose.
      const passwordHash = await hashPassword(password);

      const { queued, ...changed } = await db.transaction(async (tx) => {
        // First the lock on the user, for the same reason as in a password reset.
        const locked = await lockUser(tx, userId);
        // Changed or reset while we were checking the old one.
        if (locked?.passwordHash !== checkedHash) throw new AppError('INVALID_CREDENTIALS');
        const { user } = locked;

        await savePasswordHash(tx, userId, passwordHash);
        const newSessionToken = await sessions.endElsewhere(tx, userId, sessionToken);
        await deleteSignInAttempts(tx, userId);
        await cancelOtherResetCodes(tx, { email: user.email }, clock());
        return {
          user,
          sessionToken: newSessionToken,
          deviceToken: await sessions.trustDevice(tx, userId),
          queued: await emailService.queue(tx, { to: user.email, template: 'password_changed' }),
        };
      });

      const content = renderPasswordChangedEmail({ locale: changed.user.locale });
      return { ...changed, tellOwner: () => emailService.notify(queued, content) };
    },
  };
}
