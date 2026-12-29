import { randomUUIDv7 } from 'node:crypto';
import type { Db, Tx } from '../../db/client.ts';
import {
  CODE_VALID_MINUTES,
  renderCodeEmail,
  type CodeEmailPurpose,
} from '../../email/code-email.ts';
import type { EmailTemplate } from '../../email/email-repository.ts';
import type { EmailContent } from '../../email/email-sender.ts';
import type { EmailService, QueuedEmail } from '../../email/email-service.ts';
import { AppError } from '../../errors.ts';
import { codeMatches, generateCode, hashCode } from './verification-code-crypto.ts';
import {
  expireOpenCodes,
  findNewestCode,
  insertCode,
  lockUser,
  markCodeUsed,
  saveFailedAttempts,
  type NewestCode,
} from './verification-code-repository.ts';

export const RESEND_AFTER_SECONDS = 60;
export const MAX_FAILED_ATTEMPTS = 5;

const TEMPLATES: Record<CodeEmailPurpose, EmailTemplate> = {
  sign_up: 'sign_up_code',
  new_device: 'new_device_code',
};

export type CodeOwner = { userId: string; purpose: CodeEmailPurpose };

/** `ready` holds the code inside `content`. Never log it or return it to the client. */
export type PreparedCode =
  | { status: 'ready'; email: QueuedEmail; content: EmailContent }
  | { status: 'recently_sent'; resendInSeconds: number };

export type CodeSent = { resendInSeconds: number };

export type VerificationCodeService = {
  /**
   * Saves a new code and its email. Runs inside the use case's transaction, for example the one
   * that creates the account. Saves nothing when a code was sent in the last 60 seconds: that
   * code still counts, and a form sent again and again cannot fill somebody's inbox.
   */
  prepareCode: (tx: Tx, owner: CodeOwner) => Promise<PreparedCode>;
  /** Call it after that transaction has committed. Throws EMAIL_FAILED. */
  sendPreparedCode: (prepared: PreparedCode) => Promise<CodeSent>;
  /** Both steps, for the resend button. Throws RESEND_TOO_SOON or EMAIL_FAILED. */
  resendCode: (owner: CodeOwner) => Promise<CodeSent>;
  /**
   * Checks a code and, if it is right, runs `onSuccess` in the same transaction: the code counts
   * as used only if those writes succeed too. Throws CODE_INVALID or CODE_EXPIRED.
   */
  verifyCode: <T>(
    attempt: CodeOwner & { code: string },
    onSuccess: (tx: Tx) => Promise<T>,
  ) => Promise<T>;
};

/** How long until a new code may be sent. 0 when it is allowed now. */
function resendWaitMs(newest: NewestCode, now: Date): number {
  // A used code is finished, and a failed email never arrived: neither makes the user wait.
  if (newest.usedAt !== null || newest.emailStatus === 'failed') return 0;
  // Not sent yet: another request is sending it now, or the server stopped in the middle.
  const sentAt = newest.emailSentAt ?? newest.createdAt;
  return Math.max(0, sentAt.getTime() + RESEND_AFTER_SECONDS * 1_000 - now.getTime());
}

export function createVerificationCodeService(options: {
  db: Db;
  emailService: EmailService;
  /** VERIFICATION_CODE_SECRET. */
  secret: string;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): VerificationCodeService {
  const { db, emailService, secret, now: clock = () => new Date() } = options;

  // Every function takes the user's lock first and reads the clock after it. Requests for one
  // user therefore go one by one, and one that had to wait does not decide with an old time.
  // The user's row and not the code's, because before the first code there is no code to lock.

  const prepareCode: VerificationCodeService['prepareCode'] = async (tx, owner) => {
    const { userId, purpose } = owner;
    const user = await lockUser(tx, userId);
    if (user === undefined) throw new Error('cannot create a code for a user that does not exist');
    const now = clock();

    const newest = await findNewestCode(tx, owner);
    const waitMs = newest === undefined ? 0 : resendWaitMs(newest, now);
    if (waitMs > 0) {
      return { status: 'recently_sent', resendInSeconds: Math.ceil(waitMs / 1_000) };
    }

    await expireOpenCodes(tx, owner, now);

    const code = generateCode();
    // Made here and not by the table's default, because the hash needs it.
    const id = randomUUIDv7();
    const email = await emailService.queue(tx, { to: user.email, template: TEMPLATES[purpose] });
    await insertCode(tx, {
      id,
      userId,
      purpose,
      emailId: email.id,
      codeHash: hashCode({ secret, codeId: id, purpose, code }),
      createdAt: now,
      expiresAt: new Date(now.getTime() + CODE_VALID_MINUTES * 60_000),
    });

    return {
      status: 'ready',
      email,
      content: renderCodeEmail({ purpose, locale: user.locale, code }),
    };
  };

  const sendPreparedCode: VerificationCodeService['sendPreparedCode'] = async (prepared) => {
    if (prepared.status === 'recently_sent') {
      return { resendInSeconds: prepared.resendInSeconds };
    }
    await emailService.deliver(prepared.email, prepared.content);
    return { resendInSeconds: RESEND_AFTER_SECONDS };
  };

  return {
    prepareCode,
    sendPreparedCode,

    resendCode: async (owner) => {
      const prepared = await db.transaction((tx) => prepareCode(tx, owner));
      if (prepared.status === 'recently_sent') {
        throw new AppError('RESEND_TOO_SOON', { retryAfterSeconds: prepared.resendInSeconds });
      }
      return sendPreparedCode(prepared);
    },

    verifyCode: async ({ userId, purpose, code }, onSuccess) => {
      // Failures are returned from the transaction, not thrown inside it: throwing would roll
      // back the count of failed attempts, and guessing would be free.
      const result = await db.transaction(async (tx) => {
        await lockUser(tx, userId);
        const now = clock();

        const newest = await findNewestCode(tx, { userId, purpose });
        if (
          newest === undefined ||
          newest.usedAt !== null ||
          now >= newest.expiresAt ||
          newest.failedAttempts >= MAX_FAILED_ATTEMPTS
        ) {
          return { ok: false, error: 'CODE_EXPIRED' } as const;
        }

        if (!codeMatches(newest.codeHash, { secret, codeId: newest.id, purpose, code })) {
          const failedAttempts = newest.failedAttempts + 1;
          await saveFailedAttempts(tx, newest.id, failedAttempts);
          // After the last attempt "try again" would be false: only a new code helps.
          const dead = failedAttempts >= MAX_FAILED_ATTEMPTS;
          return { ok: false, error: dead ? 'CODE_EXPIRED' : 'CODE_INVALID' } as const;
        }

        await markCodeUsed(tx, newest.id, now);
        return { ok: true, value: await onSuccess(tx) } as const;
      });

      if (!result.ok) throw new AppError(result.error);
      return result.value;
    },
  };
}
