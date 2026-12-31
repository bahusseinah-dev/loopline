import { eq, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client.ts';
import { emails } from '../db/schema.ts';
import { openTestDatabase, withCommits } from '../db/test-database.ts';
import { AppError } from '../errors.ts';
import { createMemoryLogger } from '../test-utils.ts';
import { renderCodeEmail } from './code-email.ts';
import { EmailSendError, type EmailMessage, type EmailSender } from './email-sender.ts';
import { createEmailService, EMAIL_TIMING, type EmailTiming } from './email-service.ts';

const CODE = '739154';
const TO = 'private.person@example.com';
const FAST: EmailTiming = { attemptMs: 1_000, waitsMs: [1, 1] };
const content = renderCodeEmail({ purpose: 'sign_up', locale: 'en', code: CODE });

let database: Database;

beforeAll(() => {
  database = openTestDatabase();
});

afterAll(async () => {
  await database.close();
});

/** Plays one step per attempt: null accepts the email, an error is thrown. */
function fakeSender(steps: (Error | null)[]): { sender: EmailSender; sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  let attempt = 0;
  return {
    sent,
    sender: {
      send: (message) => {
        const step = steps[attempt];
        attempt += 1;
        if (step === undefined) throw new Error('more attempts than expected');
        if (step !== null) return Promise.reject(step);
        sent.push(message);
        return Promise.resolve();
      },
    },
  };
}

async function readRow(id: string): Promise<typeof emails.$inferSelect | undefined> {
  const [row] = await database.db.select().from(emails).where(eq(emails.id, id));
  return row;
}

/** Queues and delivers one email like a use case does, and returns what is left behind. */
async function run(
  sender: EmailSender,
  options: { timing?: EmailTiming; logger?: Logger } = {},
): Promise<{ error: unknown; row: typeof emails.$inferSelect | undefined }> {
  const service = createEmailService({
    db: database.db,
    sender,
    logger: options.logger ?? createMemoryLogger().logger,
    timing: options.timing ?? FAST,
  });
  const queued = await database.db.transaction((tx) =>
    service.queue(tx, { to: TO, template: 'sign_up_code' }),
  );
  let error: unknown;
  try {
    await service.deliver(queued, content);
  } catch (caught) {
    error = caught;
  }
  return { error, row: await readRow(queued.id) };
}

describe('email service', () => {
  it('sends on the first attempt', async () => {
    await withCommits(database.pool, async () => {
      const { sender, sent } = fakeSender([null]);
      const { error, row } = await run(sender);

      expect(error).toBeUndefined();
      expect(sent).toEqual([{ ...content, to: TO }]);
      expect(row).toMatchObject({
        toEmail: TO,
        template: 'sign_up_code',
        status: 'sent',
        attempts: 1,
        lastError: null,
        sentAt: expect.any(Date) as Date,
      });
    });
  });

  it('tries again after a failure, and keeps the reason', async () => {
    await withCommits(database.pool, async () => {
      const { sender, sent } = fakeSender([new EmailSendError('ECONNREFUSED'), null]);
      const { error, row } = await run(sender);

      expect(error).toBeUndefined();
      expect(sent).toHaveLength(1);
      expect(row).toMatchObject({ status: 'sent', attempts: 2, lastError: 'ECONNREFUSED' });
      expect(row?.sentAt).toBeInstanceOf(Date);
    });
  });

  it('notify never throws, not even when the result cannot be saved', async () => {
    await withCommits(database.pool, async () => {
      const failed = new EmailSendError('ECONNREFUSED');
      const { logger, lines } = createMemoryLogger();
      const { sender, sent } = fakeSender([failed, failed, failed, null]);
      const service = createEmailService({ db: database.db, sender, logger, timing: FAST });

      const queue = () => service.queue(database.db, { to: TO, template: 'password_changed' });
      const refused = await queue();
      await service.notify(refused, content);
      expect(await readRow(refused.id)).toMatchObject({ status: 'failed', attempts: 3 });
      expect(JSON.stringify(lines())).not.toContain('was not saved');

      // PostgreSQL refuses this id, so the email leaves but its row cannot say so.
      await service.notify({ ...(await queue()), id: 'not a uuid' }, content);
      expect(sent).toHaveLength(1);
      expect(JSON.stringify(lines())).toContain('was not saved');
      expect(JSON.stringify(lines())).not.toContain(TO);
    });
  });

  it('fails with EMAIL_FAILED after 3 attempts', async () => {
    await withCommits(database.pool, async () => {
      const { sender, sent } = fakeSender([
        new EmailSendError('ECONNREFUSED'),
        new EmailSendError('ETIMEDOUT'),
        new EmailSendError('EENVELOPE 550'),
      ]);
      const { error, row } = await run(sender);

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'EMAIL_FAILED' });
      expect(sent).toEqual([]);
      expect(row).toMatchObject({
        status: 'failed',
        attempts: 3,
        lastError: 'EENVELOPE 550',
        sentAt: null,
      });
    });
  });

  it('stops an attempt that takes too long', async () => {
    await withCommits(database.pool, async () => {
      const slow: EmailSender = {
        send: (_message, signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              reject(new EmailSendError('EABORT'));
            });
          }),
      };
      const { error, row } = await run(slow, { timing: { attemptMs: 20, waitsMs: [1, 1] } });

      expect(error).toMatchObject({ code: 'EMAIL_FAILED' });
      expect(row).toMatchObject({ status: 'failed', attempts: 3, lastError: 'ETIMEDOUT' });
    });
  });

  it('holds no transaction open while sending, and saves each failure at once', async () => {
    await withCommits(database.pool, async () => {
      const seen: unknown[] = [];
      const sender: EmailSender = {
        send: async () => {
          // Another connection sees the row only if it is committed, and `nowait` fails at once
          // if any transaction still holds it.
          const rows = await database.db.transaction((tx) =>
            tx
              .select({ status: emails.status, attempts: emails.attempts })
              .from(emails)
              .where(eq(emails.toEmail, TO))
              .for('update', { noWait: true }),
          );
          seen.push(...rows);
          if (seen.length < 3) throw new EmailSendError('ECONNREFUSED');
        },
      };
      const { error } = await run(sender);

      expect(error).toBeUndefined();
      expect(seen).toEqual([
        { status: 'pending', attempts: 0 },
        { status: 'pending', attempts: 1 },
        { status: 'pending', attempts: 2 },
      ]);
    });
  });

  it('leaves no row when the use case rolls back', async () => {
    await withCommits(database.pool, async () => {
      const service = createEmailService({
        db: database.db,
        sender: fakeSender([]).sender,
        logger: createMemoryLogger().logger,
      });
      const failing = database.db.transaction(async (tx) => {
        await service.queue(tx, { to: TO, template: 'sign_up_code' });
        throw new Error('something else failed');
      });

      await expect(failing).rejects.toThrow('something else failed');
      expect(await database.db.select().from(emails)).toEqual([]);
    });
  });

  it('never stores or logs the code, even when the mail error quotes it', async () => {
    await withCommits(database.pool, async () => {
      const quoting = `rejected: ${content.text}`;
      const { logger, lines } = createMemoryLogger();
      const { sender } = fakeSender([
        new EmailSendError(quoting),
        Object.assign(new Error(quoting), { response: quoting, code: CODE }),
        new EmailSendError('EMESSAGE 554'),
      ]);
      const { error } = await run(sender, { logger });
      await run(fakeSender([null]).sender, { logger });
      // What a caller would do with the error must be safe as well.
      logger.error({ err: error }, 'request failed');

      const stored = await database.db.execute(sql`select emails::text as row from emails`);
      expect(stored.rows).toHaveLength(2);
      expect(JSON.stringify(stored.rows)).not.toContain(CODE);

      const log = JSON.stringify(lines());
      expect(log).toContain('email attempt failed');
      expect(log).toContain('email failed');
      expect(log).toContain('email sent');
      expect(log).not.toContain(CODE);
      expect(log).not.toContain(TO);
    });
  });

  it('makes 3 attempts and takes 9 seconds at worst', () => {
    const attempts = EMAIL_TIMING.waitsMs.length + 1;
    const waits = EMAIL_TIMING.waitsMs.reduce((sum, wait) => sum + wait, 0);
    expect(attempts).toBe(3);
    expect(attempts * EMAIL_TIMING.attemptMs + waits).toBe(9_000);
  });
});
