import { randomUUIDv7 } from 'node:crypto';
import type { Db, Tx } from '../../db/client.ts';
import { renderAccountExistsEmail } from '../../email/account-exists-email.ts';
import {
  CODE_VALID_MINUTES,
  renderCodeEmail,
  type CodeEmailPurpose,
} from '../../email/code-email.ts';
import {
  findRecentEmailTimes,
  lockAddress,
  type EmailTemplate,
} from '../../email/email-repository.ts';
import { renderNoAccountEmail } from '../../email/no-account-email.ts';
import type { EmailContent } from '../../email/email-sender.ts';
import type { EmailService, QueuedEmail } from '../../email/email-service.ts';
import { AppError } from '../../errors.ts';
import { LIMITS, type Limits } from './limits.ts';
import { codeMatches, generateCode, hashCode } from './verification-code-crypto.ts';
import {
  expireOpenCodes,
  findAccountByEmail,
  findNewestCode,
  insertCode,
  lockOwner,
  markCodeUsed,
  saveFailedAttempts,
  type CodeOwner,
  type NewestCode,
  type Recipient,
} from './verification-code-repository.ts';

export const RESEND_AFTER_SECONDS = 60;

const TEMPLATES: Record<CodeEmailPurpose, EmailTemplate> = {
  sign_up: 'sign_up_code',
  new_device: 'new_device_code',
  password_reset: 'password_reset_code',
};

/**
 * Which emails count together towards the limit. Both kinds of answer to a sign-up, and both to a
 * password reset: with only one of them, the limit would say who has an account. Each purpose
 * apart: a stranger's sign-ups must not use up the codes that an owner needs (D144, D153).
 */
const COUNTED_TOGETHER: Record<CodeEmailPurpose, EmailTemplate[]> = {
  sign_up: ['sign_up_code', 'account_exists'],
  new_device: ['new_device_code'],
  password_reset: ['password_reset_code', 'no_account'],
};

export type { CodeOwner };

type CodeMessage = { to: string; template: EmailTemplate; content: EmailContent };

/** `ready` holds the code inside `content`. Never log it or return it to the client. */
export type PreparedCode =
  | { status: 'ready'; email: QueuedEmail; content: EmailContent }
  | { status: 'recently_sent'; resendInSeconds: number };

export type CodeSent = { resendInSeconds: number };

/** `emailFailed` is about the newest code: true when its email could not be sent. */
export type SendingState = CodeSent & { emailFailed: boolean };

export type VerificationCodeService = {
  /**
   * Saves a new code and its email. Runs inside the use case's transaction, for example the one
   * that saves the sign-up attempt. Saves nothing when a code was sent in the last 60 seconds: that
   * code still counts, and a form sent again and again cannot fill somebody's inbox. Throws
   * TOO_MANY_ATTEMPTS when the address had too many emails of this kind.
   */
  prepareCode: (tx: Tx, owner: CodeOwner) => Promise<PreparedCode>;
  /** Call it after that transaction has committed. Throws EMAIL_FAILED. */
  sendPreparedCode: (prepared: PreparedCode) => Promise<CodeSent>;
  /** Both steps, for the resend button. Throws RESEND_TOO_SOON, TOO_MANY_ATTEMPTS or EMAIL_FAILED. */
  resendCode: (owner: CodeOwner) => Promise<CodeSent>;
  /** For the code page. `resendInSeconds` is 0 when `resendCode` is allowed now. Changes nothing. */
  readSendingState: (owner: CodeOwner) => Promise<SendingState>;
  /**
   * Checks a code and, if it is right, runs `onSuccess` in the same transaction: the code counts
   * as used only if those writes succeed too. Throws CODE_INVALID or CODE_EXPIRED.
   */
  verifyCode: <T>(
    attempt: CodeOwner & { code: string },
    onSuccess: (tx: Tx) => Promise<T>,
  ) => Promise<T>;
};

/** Whole seconds until a new code may be sent, rounded up. 0 when it is allowed now. */
function resendWaitSeconds(newest: NewestCode | undefined, now: Date): number {
  if (newest === undefined) return 0;
  // A used code is finished, and a failed email never arrived: neither makes the user wait.
  if (newest.usedAt !== null || newest.emailStatus === 'failed') return 0;
  // Not sent yet: another request is sending it now, or the server stopped in the middle.
  const sentAt = newest.emailSentAt ?? newest.createdAt;
  const waitMs = sentAt.getTime() + RESEND_AFTER_SECONDS * 1_000 - now.getTime();
  return Math.max(0, Math.ceil(waitMs / 1_000));
}

export function createVerificationCodeService(options: {
  db: Db;
  emailService: EmailService;
  /** VERIFICATION_CODE_SECRET. */
  secret: string;
  limits?: Limits;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): VerificationCodeService {
  const { db, emailService, secret, limits = LIMITS, now: clock = () => new Date() } = options;

  // Every function takes the owner's lock first and reads the clock after it. Requests for one
  // owner therefore go one by one, and one that had to wait does not decide with an old time.
  // The owner's row and not the code's, because before the first code there is no code to lock.

  /**
   * Somebody signs up with an email that has an account, or resets the password of an email that
   * has none: the email says so, and the code is sent to nobody. All the rest is the same as in
   * the other case, so the person at the form cannot see the difference (D139, D153).
   */
  async function writeMessage(
    tx: Tx,
    { purpose }: CodeOwner,
    recipient: Recipient,
    code: string,
  ): Promise<CodeMessage> {
    const account =
      purpose === 'new_device' ? undefined : await findAccountByEmail(tx, recipient.email);

    if (purpose === 'password_reset') {
      if (account === undefined) {
        return {
          to: recipient.email,
          template: 'no_account',
          content: renderNoAccountEmail({ locale: recipient.locale }),
        };
      }
      return {
        to: account.email,
        template: TEMPLATES[purpose],
        content: renderCodeEmail({ purpose, locale: account.locale, code }),
      };
    }

    if (account !== undefined) {
      return {
        to: account.email,
        template: 'account_exists',
        content: renderAccountExistsEmail({ locale: account.locale }),
      };
    }
    return {
      to: recipient.email,
      template: TEMPLATES[purpose],
      content: renderCodeEmail({ purpose, locale: recipient.locale, code }),
    };
  }

  /**
   * Call it with the address locked, or two requests at the same moment would both see the last
   * free place. For a new device the lock on the user is enough: nobody else gets these emails.
   * The windows slide: a place is free again when the oldest email leaves the window.
   */
  async function checkAddressLimits(
    tx: Tx,
    purpose: CodeEmailPurpose,
    address: string,
    now: Date,
  ): Promise<void> {
    const rules = limits.codeEmailsPerAddress;
    const longestMs = Math.max(...rules.map((rule) => rule.windowMs));
    const times = await findRecentEmailTimes(tx, {
      to: address,
      templates: COUNTED_TOGETHER[purpose],
      after: new Date(now.getTime() - longestMs),
      limit: Math.max(...rules.map((rule) => rule.max)),
    });
    const waits = rules.map(({ max, windowMs }) => {
      // Newest first, so this is the email that has to leave the window.
      const blocking = times[max - 1];
      return blocking === undefined ? 0 : blocking.getTime() + windowMs - now.getTime();
    });
    const waitMs = Math.max(...waits);
    if (waitMs > 0) {
      const retryAfterSeconds = Math.ceil(waitMs / 1_000);
      throw new AppError('TOO_MANY_ATTEMPTS', { retryAfterSeconds });
    }
  }

  const prepareCode: VerificationCodeService['prepareCode'] = async (tx, owner) => {
    const recipient = await lockOwner(tx, owner);
    if (recipient === undefined) throw new Error('the owner of the code does not exist');
    // Always after the owner's lock, never before it, so two requests cannot block each other.
    if (owner.purpose !== 'new_device') await lockAddress(tx, recipient.email);
    const now = clock();

    const resendInSeconds = resendWaitSeconds(await findNewestCode(tx, owner), now);
    if (resendInSeconds > 0) return { status: 'recently_sent', resendInSeconds };

    await checkAddressLimits(tx, owner.purpose, recipient.email, now);

    await expireOpenCodes(tx, owner, now);

    const code = generateCode();
    // Made here and not by the table's default, because the hash needs it.
    const id = randomUUIDv7();
    const { to, template, content } = await writeMessage(tx, owner, recipient, code);
    const email = await emailService.queue(tx, { to, template });
    await insertCode(tx, {
      ...owner,
      id,
      emailId: email.id,
      codeHash: hashCode({ secret, codeId: id, purpose: owner.purpose, code }),
      createdAt: now,
      expiresAt: new Date(now.getTime() + CODE_VALID_MINUTES * 60_000),
    });

    return { status: 'ready', email, content };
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

    readSendingState: async (owner) => {
      const newest = await findNewestCode(db, owner);
      return {
        resendInSeconds: resendWaitSeconds(newest, clock()),
        emailFailed: newest?.emailStatus === 'failed',
      };
    },

    verifyCode: async ({ code, ...owner }, onSuccess) => {
      // Failures are returned from the transaction, not thrown inside it: throwing would roll
      // back the count of failed attempts, and guessing would be free.
      const result = await db.transaction(async (tx) => {
        await lockOwner(tx, owner);
        const now = clock();

        const newest = await findNewestCode(tx, owner);
        if (
          newest === undefined ||
          newest.usedAt !== null ||
          now >= newest.expiresAt ||
          newest.failedAttempts >= limits.wrongTriesPerCode
        ) {
          return { ok: false, error: 'CODE_EXPIRED' } as const;
        }

        if (
          !codeMatches(newest.codeHash, { secret, codeId: newest.id, purpose: owner.purpose, code })
        ) {
          const failedAttempts = newest.failedAttempts + 1;
          await saveFailedAttempts(tx, newest.id, failedAttempts);
          // After the last attempt "try again" would be false: only a new code helps.
          const dead = failedAttempts >= limits.wrongTriesPerCode;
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
