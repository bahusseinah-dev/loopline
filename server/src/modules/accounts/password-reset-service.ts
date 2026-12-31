import type { PasswordResetRequest } from '@loopline/shared';
import type { Db } from '../../db/client.ts';
import type { EmailService } from '../../email/email-service.ts';
import { renderPasswordChangedEmail } from '../../email/password-changed-email.ts';
import { AppError } from '../../errors.ts';
import { hashPassword } from './password-crypto.ts';
import {
  cancelOtherResetCodes,
  deleteOldPasswordResets,
  endPasswordReset,
  findOpenPasswordReset,
  insertPasswordReset,
  lockUserByEmail,
  savePasswordHash,
  type PasswordResetAttempt,
} from './password-reset-repository.ts';
import { checkNewPassword } from './password-rules.ts';
import type { SessionService, SignedInUser } from './session-service.ts';
import { deleteSignInAttempts } from './sign-in-repository.ts';
import { createToken, hashToken } from './token-crypto.ts';
import type {
  CodeSent,
  SendingState,
  VerificationCodeService,
} from './verification-code-service.ts';

const HOUR_MS = 60 * 60_000;
export const PASSWORD_RESET_VALID_MS = HOUR_MS;
/** Longer than the daily limit looks back, because that limit counts the emails deleted here. */
const DELETE_AFTER_MS = 24 * HOUR_MS;

/** The tokens are for the browser's cookies. Never log them. */
export type ConfirmedPasswordReset = {
  user: SignedInUser;
  sessionToken: string;
  deviceToken: string;
  /** Sends the "password changed" email. Never throws: the new password already works. */
  tellOwner: () => Promise<void>;
};

export type PasswordResetService = {
  /**
   * Saves an attempt and a code for any email, with or without an account (D153). `token` is for
   * the browser's cookie, and `send` is a separate step for the same reason as in sign-up. Throws
   * TOO_MANY_ATTEMPTS.
   */
  startPasswordReset: (
    input: PasswordResetRequest,
  ) => Promise<{ token: string; send: () => Promise<CodeSent> }>;
  /** What the code page shows. Throws NOT_FOUND. */
  findOpenPasswordReset: (token: string) => Promise<{ email: string } & SendingState>;
  /** Throws NOT_FOUND, RESEND_TOO_SOON, TOO_MANY_ATTEMPTS or EMAIL_FAILED. */
  resendPasswordResetCode: (token: string) => Promise<CodeSent>;
  /**
   * Saves the new password, signs the user out everywhere, and signs this browser in. Throws
   * NOT_FOUND, VALIDATION, CODE_INVALID or CODE_EXPIRED.
   */
  confirmPasswordReset: (input: {
    token: string;
    code: string;
    password: string;
    oldSessionToken?: string | undefined;
  }) => Promise<ConfirmedPasswordReset>;
};

export function createPasswordResetService(options: {
  db: Db;
  verificationCodes: VerificationCodeService;
  sessions: SessionService;
  emailService: EmailService;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): PasswordResetService {
  const { db, verificationCodes, sessions, emailService } = options;
  const { now: clock = () => new Date() } = options;

  async function openAttempt(token: string): Promise<PasswordResetAttempt> {
    const attempt = await findOpenPasswordReset(db, hashToken(token), clock());
    if (attempt === undefined) throw new AppError('NOT_FOUND');
    return attempt;
  }

  return {
    // As in sign-up, nothing here asks whether the email has an account. Only the text of the
    // email depends on it (see writeMessage in verification-code-service.ts).
    startPasswordReset: async ({ email, locale }) => {
      const token = createToken();
      const prepared = await db.transaction(async (tx) => {
        const now = clock();
        await deleteOldPasswordResets(tx, new Date(now.getTime() - DELETE_AFTER_MS));
        const attempt = await insertPasswordReset(tx, {
          tokenHash: hashToken(token),
          email,
          locale,
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_VALID_MS),
          createdAt: now,
        });
        return verificationCodes.prepareCode(tx, {
          purpose: 'password_reset',
          passwordResetAttemptId: attempt.id,
        });
      });
      return { token, send: () => verificationCodes.sendPreparedCode(prepared) };
    },

    findOpenPasswordReset: async (token) => {
      // The email as it was typed. In the letters of the account it would give the account away.
      const { id, email } = await openAttempt(token);
      const owner = { purpose: 'password_reset', passwordResetAttemptId: id } as const;
      return { email, ...(await verificationCodes.readSendingState(owner)) };
    },

    resendPasswordResetCode: async (token) => {
      const { id } = await openAttempt(token);
      return verificationCodes.resendCode({
        purpose: 'password_reset',
        passwordResetAttemptId: id,
      });
    },

    confirmPasswordReset: async ({ token, code, password, oldSessionToken }) => {
      const { id, email } = await openAttempt(token);
      // Before the code, so a weak password does not use up a try.
      checkNewPassword(password);
      // Also before it, and for every email: hashing is slow, so hashing only after a correct code
      // or only for an account would say something. And no lock is held during the slow part.
      const passwordHash = await hashPassword(password);

      const confirmed = await verificationCodes.verifyCode(
        { purpose: 'password_reset', passwordResetAttemptId: id, code },
        async (tx) => {
          const now = clock();
          // First the lock on the user. Every sign-in needs it too, so one with the old password
          // is either finished, and ended below, or it waits and then sees the new password.
          const user = await lockUserByEmail(tx, email);
          // Somebody guessed a code that was sent to nobody.
          if (user === undefined) return undefined;

          await savePasswordHash(tx, user.id, passwordHash);
          await sessions.endEverywhere(tx, user.id);
          await deleteSignInAttempts(tx, user.id);
          await endPasswordReset(tx, id, now);
          await cancelOtherResetCodes(tx, { id, email }, now);
          return {
            user,
            sessionToken: await sessions.createSession(tx, user.id, oldSessionToken),
            deviceToken: await sessions.trustDevice(tx, user.id),
            queued: await emailService.queue(tx, { to: user.email, template: 'password_changed' }),
          };
        },
      );
      // The code stays used, because this throws only after the transaction. The same answer as
      // in sign-up, and it does not say that there is no account.
      if (confirmed === undefined) throw new AppError('CODE_EXPIRED');

      const { queued, ...signedIn } = confirmed;
      const content = renderPasswordChangedEmail({ locale: signedIn.user.locale });
      return { ...signedIn, tellOwner: () => emailService.notify(queued, content) };
    },
  };
}
