import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from 'pino';
import type { Db } from '../db/client.ts';
import { AppError } from '../errors.ts';
import {
  insertPendingEmail,
  markEmailSent,
  recordFailedAttempt,
  type EmailDb,
  type EmailTemplate,
} from './email-repository.ts';
import { EmailSendError, type EmailContent, type EmailSender } from './email-sender.ts';

export type EmailTiming = {
  /** The longest one attempt may take, from connecting to the server's last reply. */
  attemptMs: number;
  /** The pause after each failed attempt. One more attempt follows each pause. */
  waitsMs: readonly number[];
};

// 3 attempts (decision 84), and 9 seconds at worst: 3 x 2.5 + 0.5 + 1. The user is waiting for
// the answer, and it must stay under the server's 10 second shutdown limit (decision 137).
export const EMAIL_TIMING: EmailTiming = { attemptMs: 2_500, waitsMs: [500, 1_000] };

export type QueuedEmail = { id: string; to: string; template: EmailTemplate };

export type EmailService = {
  /**
   * Saves the row as `pending`. Call it inside the use case's transaction. It takes no content,
   * so a verification code cannot end up in the table.
   */
  queue: (tx: EmailDb, email: { to: string; template: EmailTemplate }) => Promise<QueuedEmail>;
  /**
   * Sends the email and waits for the result. Call it after the transaction has committed: a
   * slow mail server must not keep a transaction, and its locks, open. Throws EMAIL_FAILED when
   * every attempt failed.
   */
  deliver: (email: QueuedEmail, content: EmailContent) => Promise<void>;
  /**
   * The same, for an email about something that is already done. It never throws: the log and the
   * row say that the email failed, and the user must not think that their action did.
   */
  notify: (email: QueuedEmail, content: EmailContent) => Promise<void>;
};

export function createEmailService(options: {
  db: Db;
  sender: EmailSender;
  logger: Logger;
  timing?: EmailTiming;
  /** The clock, so tests can move it. */
  now?: () => Date;
}): EmailService {
  const { db, sender, logger, timing = EMAIL_TIMING, now = () => new Date() } = options;

  /** Returns null when the email was sent, or else a short reason that is safe to store. */
  async function attemptOnce(to: string, content: EmailContent): Promise<string | null> {
    const signal = AbortSignal.timeout(timing.attemptMs);
    try {
      await sender.send({ ...content, to }, signal);
      return null;
    } catch (error) {
      if (signal.aborted) return 'ETIMEDOUT';
      return error instanceof EmailSendError ? error.reason : 'UNKNOWN';
    }
  }

  const deliver: EmailService['deliver'] = async ({ id, to, template }, content) => {
    const lastAttempt = timing.waitsMs.length + 1;

    for (let attempt = 1; attempt <= lastAttempt; attempt += 1) {
      const reason = await attemptOnce(to, content);
      // No address in the log, and never the content.
      const details = { emailId: id, template, attempt };

      if (reason === null) {
        await markEmailSent(db, id, { attempts: attempt, sentAt: now() });
        logger.info(details, 'email sent');
        return;
      }

      const final = attempt === lastAttempt;
      await recordFailedAttempt(db, id, { attempts: attempt, reason, final });
      if (final) {
        logger.error({ ...details, reason }, 'email failed');
        throw new AppError('EMAIL_FAILED');
      }
      logger.warn({ ...details, reason }, 'email attempt failed');
      await sleep(timing.waitsMs[attempt - 1]);
    }
  };

  return {
    queue: async (tx, email) => ({
      ...email,
      id: await insertPendingEmail(tx, { ...email, createdAt: now() }),
    }),

    deliver,

    notify: async (email, content) => {
      try {
        await deliver(email, content);
      } catch (err) {
        // EMAIL_FAILED was already logged, with its reason.
        if (err instanceof AppError) return;
        logger.error({ err, emailId: email.id }, 'the result of an email was not saved');
      }
    },
  };
}
